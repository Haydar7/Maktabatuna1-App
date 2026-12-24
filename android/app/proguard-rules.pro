# Keep Capacitor core & custom plugins accessible to the JS bridge
-keep class com.maktabatuna.app.MainActivity { *; }
-keep class com.maktabatuna.app.plugins.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod public *;
    @com.getcapacitor.annotation.ActivityCallback *;
}
-keep class com.getcapacitor.** { *; }
-dontwarn com.getcapacitor.**

# Keep ONNX Runtime Android JNI bindings & native OCR contracts
-keep class ai.onnxruntime.** { *; }
-dontwarn ai.onnxruntime.**
-keep class com.maktabatuna.app.ocr.** { *; }

# Keep local llama.cpp JNI bridge & contracts
-keep class com.maktabatuna.app.ai.** { *; }
