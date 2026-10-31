# Installer presentation

`ogk-installer-ui.c` is a small x86 Unicode NSIS presentation plug-in. It draws
the existing installer controls with the Electron design system's colors,
10 px panels, 8 px buttons, and rounded progress bars. Standard NSIS controls
retain keyboard interaction and accessibility roles. The window has its own
draggable brand bar with minimize/close controls, and a shared layout for every
page. Windows GDI+ draws the UI text; the installed Microsoft YaHei UI family
avoids the legacy controls' print/font fallback and clipped label metrics.
Installation, registry,
paths, elevation, file replacement and app launching remain in NSIS.

The checked-in DLL lets Windows release builders package without another UI
runtime or compiler. `beforePack` and `artifactBuildStarted` verify source/DLL hashes against the
manifest and refuse stale outputs, including packaging prebuilt apps. Rebuild after editing the C source:

```powershell
node scripts/build-installer-ui.cjs --compiler <path-to-x86-tcc.exe>
```

Use the official TinyCC 0.9.27 Windows x86 distribution linked from
<https://bellard.org/tcc/>. The compiler stays outside the application package.
The plug-in uses only Windows system libraries (including built-in GDI+) and the Windows C runtime;
no compiler runtime DLL is shipped. No debug/source paths are embedded.

`installer.nsh` distinguishes first installation from a registered installation.
First installation has welcome, scope, directory, real progress and completion
pages. Existing installations (including a manually opened package) proceed
automatically using their registered path/scope and reopen after success.
App-triggered updating still requires the app's “现在安装 / 暂不安装” choice.
Failures remain on the error page and do not start the app.

The welcome page introduces the six product capabilities with code-native icons.
Scope rows keep native radio/keyboard semantics and align their titles, permission
notes and selection marks. Pages are laid out before they become visible, including
the stock MUI directory page via `directory-page.nsh`. Per-control paint buffers
and an opaque 24-bit snapshot cover NSIS page replacement while the real window
remains visible and redraws behind it. Push buttons use owner drawing so
NSIS label/default-button changes cannot expose the stock Windows button style.
Text uses ClearType at native resolution; the native directory edit sits inside
a separately painted border and keeps its own selection/caret/scroll behavior.
Only the composed page image moves; native control rectangles remain fixed.
Each new page is cached once; animation frames copy its pixels and redraw only
small vector glyphs. An owned, nonactivating overlay passes input to the real
window and avoids child clipping when restoring it after the animation.
Content enters over 230 ms with a 20 px slide and an icon-block size/corner
change; Windows client-area animation preferences disable both effects.

`install-details.nsh` restores real NSIS detail output after electron-builder's
section-start suppression in normal/elevated instances, preserving its shortcut
paths and running-app checks. The log keeps its
native rows, scrolling, keyboard and accessibility data; the plug-in paints those
same rows with the shared font/color. Progress continues to come from NSIS.
