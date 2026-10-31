using System.Text;
using OGKToolBox.Core.Models;
using OGKToolBox.Infrastructure.Configuration;

namespace OGKToolBox.Tests;

public sealed class GameConfigurationInspectorTests
{
    [Fact]
    public async Task ReadsKnownAndUnknownFieldsMasksIdentifiersAndDiscoversMods()
    {
        using var temp = new TempDirectory();
        var cancellationToken = TestContext.Current.CancellationToken;
        Directory.CreateDirectory(Path.Combine(temp.Path, "BepInEx", "config"));
        Directory.CreateDirectory(Path.Combine(temp.Path, "BepInEx", "monomod"));
        Directory.CreateDirectory(Path.Combine(temp.Path, "BepInEx", "plugins"));
        Directory.CreateDirectory(Path.Combine(temp.Path, "BepInEx", "plugins", "Nested"));
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "segatools.ini"),
            "[keychip]\r\nid=A12345678901\r\n[custom]\r\nfutureOption=keep-me\r\n", new UTF8Encoding(true), cancellationToken);
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "mu3.ini"),
            "[Sound]\r\nWasapiExclusive=1\r\n", cancellationToken);
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "BepInEx", "config", "BepInEx.cfg"),
            "[Logging.Console]\r\nEnabled = true\r\n", cancellationToken);
        await File.WriteAllBytesAsync(Path.Combine(temp.Path, "BepInEx", "monomod",
            "Assembly-CSharp.UnlockAllMusic.mm.dll"), [0, 1, 2], cancellationToken);
        await File.WriteAllBytesAsync(Path.Combine(temp.Path, "BepInEx", "monomod",
            "Assembly-CSharp.AttractVideoPlayer.mm.dll"), [0, 1, 2], cancellationToken);
        await File.WriteAllBytesAsync(Path.Combine(temp.Path, "BepInEx", "monomod",
            "Assembly-CSharp.DisableGP.mm.dll"), [0, 1, 2], cancellationToken);
        await File.WriteAllBytesAsync(Path.Combine(temp.Path, "BepInEx", "plugins",
            "Example.Plugin.dll.disabled"), [0, 1, 2], cancellationToken);
        await File.WriteAllBytesAsync(Path.Combine(temp.Path, "BepInEx", "plugins", "Nested",
            "Nested.Plugin.dll"), [0, 1, 2], cancellationToken);

        var snapshot = await new GameConfigurationInspector().InspectAsync(
            new GameInstallation(temp.Path), cancellationToken);

        Assert.Equal(3, snapshot.Files.Count);
        var segaTools = Assert.Single(snapshot.Files, file => file.Kind == GameConfigurationFileKind.SegaTools);
        var identifier = Assert.Single(segaTools.Entries, entry => entry.Key == "id");
        Assert.True(identifier.IsKnown);
        Assert.True(identifier.IsSensitive);
        Assert.Equal("A12345678901", identifier.Value);
        Assert.NotEqual(identifier.Value, identifier.DisplayValue);
        Assert.DoesNotContain("123456", identifier.DisplayValue);
        Assert.Contains(segaTools.Entries, entry => entry.Key == "futureOption" && !entry.IsKnown);
        var keyboard = Assert.Single(segaTools.Entries,
            entry => entry.Section == "io4" && entry.Key == "keyboard");
        Assert.False(keyboard.IsPresent);
        Assert.Equal("1", keyboard.DefaultValue);

        Assert.Contains(snapshot.Mods, mod => mod.Name == "UnlockAllMusic"
            && mod.Kind == InstalledModKind.MonoModPatch && mod.IsEnabled);
        Assert.Contains(snapshot.Mods, mod => mod.Name == "Example.Plugin"
            && mod.Kind == InstalledModKind.BepInExPlugin && !mod.IsEnabled);
        Assert.DoesNotContain(snapshot.Mods, mod => mod.Name == "Nested.Plugin");
        Assert.Contains(snapshot.Mods, mod => mod.Name == "AttractVideoPlayer"
            && mod.NameText == "禁用待机时视频展示");
        Assert.Contains(snapshot.Mods, mod => mod.Name == "DisableGP"
            && mod.NameText == "移除投币和更改 GP");
    }

    [Theory]
    [InlineData("config_client.json", "bom")]
    [InlineData("config_common.json", "bom")]
    [InlineData("config_server.json", "bom")]
    [InlineData("config_client.json", "utf16")]
    [InlineData("config_common.json", "empty")]
    [InlineData("config_server.json", "invalid")]
    [InlineData("config_common.json", "valid")]
    public async Task IgnoresAmDaemonJsonWithoutReadingOrChangingIt(string fileName, string format)
    {
        using var temp = new TempDirectory();
        var token = TestContext.Current.CancellationToken;
        byte[] bytes = format switch
        {
            "bom" => Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes("{}")).ToArray(),
            "utf16" => Encoding.Unicode.GetPreamble().Concat(Encoding.Unicode.GetBytes("{}")).ToArray(),
            "empty" => [],
            "invalid" => Encoding.UTF8.GetBytes("{invalid"),
            _ => Encoding.UTF8.GetBytes("{\"network\":true}")
        };
        var jsonPath = Path.Combine(temp.Path, fileName);
        await File.WriteAllBytesAsync(jsonPath, bytes, token);
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "segatools.ini"), "[dns]\ndefault=example.invalid\n", token);
        Directory.CreateDirectory(Path.Combine(temp.Path, "BepInEx", "plugins"));
        await File.WriteAllBytesAsync(Path.Combine(temp.Path, "BepInEx", "plugins", "Example.dll"), [0, 1, 2], token);

        var snapshot = await new GameConfigurationInspector().InspectAsync(new GameInstallation(temp.Path), token);

        Assert.Equal(3, snapshot.Files.Count);
        var segaTools = Assert.Single(snapshot.Files, file => file.Kind == GameConfigurationFileKind.SegaTools);
        Assert.Contains(segaTools.Entries, entry => entry.Key == "default" && entry.Value == "example.invalid");
        Assert.Null(segaTools.ReadError);
        Assert.Single(snapshot.Mods);
        Assert.Equal(bytes, await File.ReadAllBytesAsync(jsonPath, token));
    }

    [Theory]
    [InlineData("segatools.ini", GameConfigurationFileKind.SegaTools)]
    [InlineData("mu3.ini", GameConfigurationFileKind.Mu3)]
    [InlineData("BepInEx/config/BepInEx.cfg", GameConfigurationFileKind.BepInEx)]
    public async Task ReportsUnreadableFileWithoutLosingOtherConfigurationAndRecoversOnRetry(
        string relativePath, GameConfigurationFileKind blockedKind)
    {
        using var temp = new TempDirectory();
        var token = TestContext.Current.CancellationToken;
        Directory.CreateDirectory(Path.Combine(temp.Path, "BepInEx", "config"));
        foreach (var name in new[] { "segatools.ini", "mu3.ini", "BepInEx/config/BepInEx.cfg" })
            await File.WriteAllTextAsync(Path.Combine(temp.Path, name), "[custom]\nvalue=keep\n", token);
        var blockedPath = Path.GetFullPath(Path.Combine(temp.Path, relativePath));
        var inspector = new GameConfigurationInspector();
        using (var locked = new FileStream(blockedPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        {
            var snapshot = await inspector.InspectAsync(new GameInstallation(temp.Path), token);
            var failed = Assert.Single(snapshot.Files, file => file.Kind == blockedKind);
            Assert.True(failed.Exists);
            Assert.Contains(Path.GetFileName(blockedPath), failed.ReadError);
            Assert.Equal("读取失败", failed.StatusText);
            Assert.Empty(failed.Entries);
            Assert.Empty(failed.ContentHash);
            Assert.Contains(snapshot.Diagnostics, item => item.Code == "CONFIG_READ_FAILED" && item.SourcePath == blockedPath);
            Assert.All(snapshot.Files.Where(file => file.Kind != blockedKind), file =>
            {
                Assert.Null(file.ReadError);
                Assert.Contains(file.Entries, entry => entry.Key == "value" && entry.Value == "keep");
            });
            Assert.DoesNotContain(snapshot.Diagnostics, item => item.Code == "SEGATOOLS_CONFIG_MISSING");
        }
        var recovered = await inspector.InspectAsync(new GameInstallation(temp.Path), token);
        Assert.All(recovered.Files, file => Assert.Null(file.ReadError));
        Assert.DoesNotContain(recovered.Diagnostics, item => item.Code == "CONFIG_READ_FAILED");
    }

    [Fact]
    public async Task DoesNotOpenAmDaemonJsonEvenWhenItIsExclusivelyLocked()
    {
        using var temp = new TempDirectory();
        var token = TestContext.Current.CancellationToken;
        var jsonPath = Path.Combine(temp.Path, "config_common.json");
        await File.WriteAllTextAsync(jsonPath, "{}", token);
        using var locked = new FileStream(jsonPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None);
        var snapshot = await new GameConfigurationInspector().InspectAsync(new GameInstallation(temp.Path), token);
        Assert.Equal(3, snapshot.Files.Count);
        Assert.DoesNotContain(snapshot.Diagnostics, item => item.Code == "CONFIG_READ_FAILED");
    }

    [Fact]
    public async Task ReportsMissingOptionalConfigurationWithoutThrowing()
    {
        using var temp = new TempDirectory();

        var snapshot = await new GameConfigurationInspector().InspectAsync(
            new GameInstallation(temp.Path), TestContext.Current.CancellationToken);

        Assert.Empty(snapshot.Mods);
        Assert.Contains(snapshot.Diagnostics, item => item.Code == "SEGATOOLS_CONFIG_MISSING");
        Assert.Contains(snapshot.Diagnostics, item => item.Code == "BEPINEX_NOT_INSTALLED");
    }

    [Fact]
    public async Task AddsMissingVanillaMu3OptionsAsEditableEntries()
    {
        using var temp = new TempDirectory();
        var token = TestContext.Current.CancellationToken;
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "mu3.ini"), "[AM]\nIgnoreError=0\n", token);

        var snapshot = await new GameConfigurationInspector().InspectAsync(new GameInstallation(temp.Path), token);
        var mu3 = Assert.Single(snapshot.Files, file => file.Kind == GameConfigurationFileKind.Mu3);
        var optionDev = Assert.Single(mu3.Entries, entry => entry.Section == "AM" && entry.Key == "OptionDev");
        Assert.False(optionDev.IsPresent);
        Assert.Equal("0", optionDev.DefaultValue);
        Assert.Empty(optionDev.RequiredModsOrEmpty);
    }

    [Fact]
    public async Task AddsMissingSegatoolsOptionsAndReportsRequiredVfsPaths()
    {
        using var temp = new TempDirectory();
        var token = TestContext.Current.CancellationToken;
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "segatools.ini"),
            "[vfs]\namfs=\noption=option\n", token);
        await File.WriteAllTextAsync(Path.Combine(temp.Path, "mu3.ini"), "[AM]\nIgnoreError=0\n", token);

        var snapshot = await new GameConfigurationInspector().InspectAsync(new GameInstallation(temp.Path), token);
        var segaTools = Assert.Single(snapshot.Files, file => file.Kind == GameConfigurationFileKind.SegaTools);
        var portNo = Assert.Single(segaTools.Entries, entry => entry.Section == "aime" && entry.Key == "portNo");
        var scan = Assert.Single(segaTools.Entries, entry => entry.Section == "aime" && entry.Key == "scan");
        var serialPort = Assert.Single(segaTools.Entries, entry => entry.Section == "led" && entry.Key == "serialPort");
        var keychip = Assert.Single(segaTools.Entries, entry => entry.Section == "keychip" && entry.Key == "id");
        var replaceHost = Assert.Single(segaTools.Entries, entry => entry.Section == "dns" && entry.Key == "replaceHost");
        Assert.False(portNo.IsPresent);
        Assert.Equal("0", portNo.DefaultValue);
        Assert.False(scan.IsPresent);
        Assert.Equal("0x0D", scan.DefaultValue);
        Assert.False(serialPort.IsPresent);
        Assert.Equal("COM5", serialPort.DefaultValue);
        Assert.False(keychip.IsPresent);
        Assert.True(keychip.IsSensitive);
        Assert.False(replaceHost.IsPresent);
        Assert.Equal("0", replaceHost.DefaultValue);
        Assert.Equal(2, snapshot.Diagnostics.Count(item => item.Code == "SEGATOOLS_REQUIRED_PATH_MISSING"));

        var mu3 = Assert.Single(snapshot.Files, file => file.Kind == GameConfigurationFileKind.Mu3);
        Assert.DoesNotContain(mu3.Entries, entry => entry.Key is "portNo" or "scan" or "serialPort");
    }
}
