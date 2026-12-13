// Bundle the host with the exact CEF distribution selected by Cargo.lock.
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let target = std::env::current_exe()?.parent().unwrap().to_owned();
    let out = target.join("bundle");
    std::fs::create_dir_all(&out)?;
    #[cfg(target_os = "macos")]
    {
        use cef::build_util::mac::{BundleInfo, bundle};
        let info = BundleInfo::new(
            "Heswe AI",
            "com.heswe.ai",
            "Heswe AI",
            "en",
            semver::Version::parse(env!("CARGO_PKG_VERSION"))?,
        );
        let bundle = bundle(&out, &target, "ai_host", "ai-helper", None, info)?;
        // The desktop UI ships in English. Keep the matching Chromium UI strings
        // and ICU data used for Unicode text, search and international formatting.
        let resources =
            bundle.join("Contents/Frameworks/Chromium Embedded Framework.framework/Resources");
        for entry in std::fs::read_dir(resources)? {
            let path = entry?.path();
            if path.extension().is_some_and(|ext| ext == "lproj")
                && path.join("locale.pak").is_file()
                && !path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| s == "en" || s.starts_with("en_"))
            {
                std::fs::remove_dir_all(path)?;
            }
        }
        std::fs::copy(
            "resources/icon.icns",
            bundle.join("Contents/Resources/icon.icns"),
        )?;
        let status = std::process::Command::new("plutil")
            .args(["-insert", "CFBundleIconFile", "-string", "icon.icns"])
            .arg(bundle.join("Contents/Info.plist"))
            .status()?;
        if !status.success() {
            return Err("Could not set app icon".into());
        }
        let named = out.join("Heswe AI.app");
        // The generated bundle directory can be overwritten in place on a rebuild.
        if named.exists() {
            std::fs::remove_dir_all(&named)?;
        }
        std::fs::rename(bundle, &named)?;
        println!("{}", named.display());
    }
    #[cfg(target_os = "linux")]
    println!(
        "{}",
        cef::build_util::linux::bundle(&out, &target, "ai_host")?.display()
    );
    #[cfg(target_os = "windows")]
    println!(
        "{}",
        cef::build_util::win::bundle(&out, &target, "ai_host")?.display()
    );
    Ok(())
}
