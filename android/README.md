# Rem装机参谋 Android 工程

最小 WebView 壳：加载电脑端 Rem装机参谋 的局域网地址，首次打开可填写/修改地址（默认 `http://10.122.176.60:4173/`），菜单支持「设置电脑地址」「刷新」，连接失败页提供设置入口。

## 手动构建（无需 Gradle）

需要 JDK 17、Android SDK platform 34、build-tools 34.0.0：

1. `aapt2 compile --dir src/main/res -o res.zip`
2. `aapt2 link -o base.apk -I android.jar --manifest src/main/AndroidManifest.xml -R res.zip --auto-add-overlay --java gen --min-sdk-version 23 --target-sdk-version 34 --version-code 2 --version-name 2.5.0`
3. `javac -encoding UTF-8 -source 8 -target 8 -bootclasspath android.jar -d classes gen/.../R.java src/main/java/.../MainActivity.java`
4. `d8 --min-api 23 --lib android.jar --output dex <全部 .class 文件>`
5. 用 zip 工具把 `classes.dex` 加入 `base.apk`
6. `zipalign -f -p 4 unaligned.apk aligned.apk`
7. `apksigner sign --ks keystore/rem-release.keystore --ks-key-alias rem --ks-pass pass:rempcb2026 --key-pass pass:rempcb2026 --out Rem装机参谋-Android-2.5.0.apk aligned.apk`

签名密钥保存在 `keystore/rem-release.keystore`，后续升级请保持同一密钥。
