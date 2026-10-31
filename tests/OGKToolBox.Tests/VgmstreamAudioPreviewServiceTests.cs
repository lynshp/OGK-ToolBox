using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using OGKToolBox.Core.Models;
using OGKToolBox.Infrastructure.Audio;

namespace OGKToolBox.Tests;

public sealed class VgmstreamAudioPreviewServiceTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DecodesOriginalStreamOnceAndIsolatesLegacyLoopCache(bool seedLegacyCache)
    {
        // Only the repository decoder and generated anonymous audio are used; no game-root lookup.
        Assert.SkipUnless(OperatingSystem.IsWindows(), "The repository vgmstream decoder requires Windows.");
        var repository = FindRepositoryRoot();
        var decoder = Path.Combine(repository, "tools", "vgmstream", "vgmstream-cli.exe");
        Assert.SkipUnless(File.Exists(decoder), "Prepare tools/vgmstream to run this decoder integration regression.");

        var temporaryRoot = Environment.GetEnvironmentVariable("PI_SCRATCH_DIR") ?? Path.GetTempPath();
        var directory = Path.Combine(temporaryRoot, "OGKToolBox.Tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            // Spaces also exercise ProcessStartInfo.ArgumentList path quoting.
            var input = Path.Combine(directory, "synthetic loop.wav");
            WriteLoopedWave(input);
            var cache = Path.Combine(directory, "preview cache");
            Directory.CreateDirectory(cache);
            var info = new FileInfo(input);
            var sourceKey = $"{Path.GetFullPath(input)}|{info.LastWriteTimeUtc.Ticks}|{info.Length}";
            var legacyPath = Path.Combine(cache, Hash(sourceKey) + ".wav");
            var baseline = Path.Combine(directory, "default loop output.wav");

            await DecodeWithDefaultsAsync(decoder, input, baseline);
            var loopedBytes = await File.ReadAllBytesAsync(baseline, TestContext.Current.CancellationToken);
            Assert.True(ReadPcmData(baseline).Length > 8000 * sizeof(short),
                "The generated smpl loop must reproduce vgmstream's default extended playback.");
            if (seedLegacyCache) await File.WriteAllBytesAsync(legacyPath, loopedBytes, TestContext.Current.CancellationToken);

            using var service = new VgmstreamAudioPreviewService(decoder);
            var audio = new AudioReference(input, "", 0);
            var output = await service.DecodeToWaveAsync(audio, cache, TestContext.Current.CancellationToken);

            Assert.Equal(Path.Combine(cache, Hash("single-pass-v1|" + sourceKey) + ".wav"), output);
            Assert.NotEqual(legacyPath, output);
            // Exact original PCM, including the tail after the loop: verifies -i, not a trim/fade workaround.
            Assert.Equal(ReadPcmData(input), ReadPcmData(output));
            if (seedLegacyCache) Assert.Equal(loopedBytes, await File.ReadAllBytesAsync(legacyPath, TestContext.Current.CancellationToken));
            else Assert.False(File.Exists(legacyPath));

            var lastWrite = File.GetLastWriteTimeUtc(output);
            Assert.Equal(output, await service.DecodeToWaveAsync(audio, cache, TestContext.Current.CancellationToken));
            Assert.Equal(lastWrite, File.GetLastWriteTimeUtc(output));
            Assert.Empty(Directory.GetFiles(cache, "*.tmp.wav"));
        }
        finally
        {
            Directory.Delete(directory, true);
        }
    }

    private static string FindRepositoryRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
            if (File.Exists(Path.Combine(directory.FullName, "tests", "OGKToolBox.Tests", "OGKToolBox.Tests.csproj")))
                return directory.FullName;
        throw new DirectoryNotFoundException("Run this regression from the repository test build.");
    }

    private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private static async Task DecodeWithDefaultsAsync(string decoder, string input, string output)
    {
        var start = new ProcessStartInfo(decoder)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        start.ArgumentList.Add("-o");
        start.ArgumentList.Add(output);
        start.ArgumentList.Add(input);
        using var process = Process.Start(start)!;
        var stdout = process.StandardOutput.ReadToEndAsync();
        var stderr = process.StandardError.ReadToEndAsync();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(30));
        try
        {
            await process.WaitForExitAsync(timeout.Token);
            Assert.True(process.ExitCode == 0, $"vgmstream: {await stdout}\n{await stderr}");
        }
        finally
        {
            if (!process.HasExited) process.Kill(true);
        }
    }

    private static void WriteLoopedWave(string path)
    {
        using var stream = File.Create(path);
        using var writer = new BinaryWriter(stream, Encoding.ASCII);
        writer.Write("RIFF"u8);
        writer.Write(0); // RIFF size is patched below.
        writer.Write("WAVEfmt "u8);
        writer.Write(16);
        writer.Write((short)1); // PCM
        writer.Write((short)1); // mono
        writer.Write(8000);
        writer.Write(16000);
        writer.Write((short)2);
        writer.Write((short)16);
        writer.Write("smpl"u8);
        writer.Write(60); // 36-byte header + one 24-byte loop
        writer.Write(0); // manufacturer
        writer.Write(0); // product
        writer.Write(125000); // sample period (ns)
        writer.Write(60); // MIDI unity note
        writer.Write(0); // pitch fraction
        writer.Write(0); // SMPTE format
        writer.Write(0); // SMPTE offset
        writer.Write(1); // loop count
        writer.Write(0); // sampler data
        writer.Write(0); // cue ID
        writer.Write(0); // forward loop
        writer.Write(2000); // loop start
        writer.Write(3999); // inclusive loop end
        writer.Write(0); // fraction
        writer.Write(0); // indefinite repeats
        writer.Write("data"u8);
        writer.Write(8000 * sizeof(short));
        for (var sample = 0; sample < 8000; sample++)
            writer.Write((short)(sample % 1000 - 500));
        var length = stream.Length;
        stream.Position = 4;
        writer.Write((int)(length - 8));
    }

    private static byte[] ReadPcmData(string path)
    {
        using var stream = File.OpenRead(path);
        using var reader = new BinaryReader(stream, Encoding.ASCII);
        Assert.Equal("RIFF", Encoding.ASCII.GetString(reader.ReadBytes(4)));
        reader.ReadUInt32();
        Assert.Equal("WAVE", Encoding.ASCII.GetString(reader.ReadBytes(4)));
        while (stream.Position + 8 <= stream.Length)
        {
            var id = Encoding.ASCII.GetString(reader.ReadBytes(4));
            var size = reader.ReadInt32();
            if (id == "data") return reader.ReadBytes(size);
            stream.Seek(size + (size & 1), SeekOrigin.Current);
        }
        throw new InvalidDataException("Missing WAV data chunk.");
    }
}
