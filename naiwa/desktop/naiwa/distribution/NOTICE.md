# AskPane · Third-party notices / 第三方声明

AskPane 1.1.0-rc.4 · Windows x64 · 2026-12-22

本版采用仓库原有 MIT 源码许可，保留原作者声明。随附的许可原文及第三方权利优先适用于各自组件。AskPane 标识、头像、海报和分享图来自项目所有者提供的 AskPane-BrandKit.zip，按其指示用于本项目分发。此记录不代表额外的商标授权或对素材权属的独立证明。

The source license does not override third-party terms. See Original-MIT.txt, Frontend.txt, KaTeX-fonts.txt, Rust.txt and the individual notices in this folder. Python and frozen dependencies are covered in the adjacent python/THIRD_PARTY_NOTICES.txt. The same notices accompany the release. Retain applicable notices and corresponding source when redistributing.

## Windows public edition

| Component | Terms and source | Treatment |
|---|---|---|
| Python 3.11.9 and frozen libraries | PSF and applicable package licenses. [PyInstaller exception](https://pyinstaller.org/en/stable/license.html) | Runtime notices generated from the frozen environment. |
| OpenSSL 3.0.13 | [Apache-2.0](https://github.com/openssl/openssl/blob/openssl-3.0.13/LICENSE.txt) | ssl.txt. Both TLS runtimes originate from the CPython distribution. |
| libffi 3.4.4 | [permissive notice](https://github.com/libffi/libffi/blob/v3.4.4/LICENSE), [CPython inputs](https://github.com/python/cpython/blob/v3.11.9/PCbuild/get_externals.bat) | libffi.txt |
| webrtcvad-wheels | [MIT and WebRTC BSD](https://github.com/wiseman/py-webrtcvad/blob/master/LICENSE) | webrtcvad.txt from the installed wheel, including upstream rights. |
| PortAudio and sounddevice | [PortAudio license](https://www.portaudio.com/license.html) | Only the standard x64 audio DLL. No ASIO DLL. |
| ONNX Runtime 1.28.2 and sherpa-onnx | [MIT and third-party notices](https://github.com/microsoft/onnxruntime/tree/v1.28.2), [Apache-2.0](https://github.com/k2-fsa/sherpa-onnx) | ort-license.txt, onnx-notices.txt, sherpa-onnx.txt. No voice model weights. |
| MPL components | [MPL 2.0](https://www.mozilla.org/MPL/2.0/) | Unmodified corresponding sources for cssparser, cssparser-macros, dtoa-short, option-ext, selectors and certifi in MPL/. |
| Microsoft VC++ runtime | [Official prerequisite](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist) | Use a system installation. Both previously bundled VCRUNTIME140.dll copies excluded. |
| WebView2 | [Runtime deployment](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution) | Uses installed runtime or Microsoft download bootstrapper. No bundled Edge distribution. |
| OCR, system fonts | Windows facilities | Not redistributed. KaTeX typefaces have separate notices. |
| DeepSeek pricing reference | [Public pricing](https://api-docs.deepseek.com/zh-cn/quick_start/pricing) | Project-authored table of numerical estimates. Not a service guarantee. |

## Exclusions

The bundled .NET 10 desktop companion uses the original pet program (MIT, LIN4RUN, see sidecars/pet/LICENSE), Microsoft.NETCore.App and Microsoft.WindowsDesktop.App (see adjacent Microsoft license and third-party notices). Music and sound effects are excluded.

项目所有者于 2026-12-22 确认 AskPane 界面设计、桌宠形象及本人创作的配套素材为其原创，允许本项目在开发及 Windows 发行构建中使用、打包和分发。15 个 NWP 动画包按原清单逐项核验。此声明不扩大第三方权利范围，也不代表对原创性的独立鉴定。未核实的三个音频文件仅保留在原开发资源中。

Historical assets in older Git commits are not licensed by this notice. A separate manual web component and model downloads are outside this installer. Review their independent terms before using or redistributing them. AskPane does not grant any rights in third-party service names.
