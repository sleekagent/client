plugins { alias(libs.plugins.android.application) }
android {
    namespace = "dev.sleekagent"
    defaultConfig {
        applicationId = "dev.sleekagent"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "0.1"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }
}
dependencies {
    implementation(project(":tunnel"))
    coreLibraryDesugaring(libs.desugarJdkLibs)
}
