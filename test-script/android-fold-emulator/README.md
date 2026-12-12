# Android APK foldable integration

> Historical instructions for the previous native runtime. The original
> tools are available in the repository history before the Electron conversion.

See [the emulator method, reproduction commands and limits](../../docs/android-fold-emulator.md).
The GitHub workflow builds debug and R8-minified test APKs and runs the real
native bridge on API 35 Pixel Fold emulators. These test APKs enable WebView
inspection and must not be distributed as releases.
