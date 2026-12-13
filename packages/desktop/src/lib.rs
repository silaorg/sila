// Window host adapted from Heswe Notes (mindbook-app 50eb9db).
use cef::*;
use std::{path::PathBuf, sync::OnceLock};

#[cfg(target_os = "macos")]
mod mac;
mod window;

static START: OnceLock<String> = OnceLock::new();

fn profile_directory() -> PathBuf {
    if let Some(path) = std::env::var_os("HESWE_AI_USER_DATA").filter(|p| !p.is_empty()) {
        return std::path::absolute(path).expect("Cannot resolve AI profile");
    }
    directories::BaseDirs::new()
        .expect("Cannot locate app data")
        .config_dir()
        .join("Heswe AI")
}

#[allow(clippy::not_unsafe_ptr_arg_deref)]
pub fn run(args: &MainArgs, sandbox: *mut u8) -> i32 {
    #[cfg(target_os = "macos")]
    let _loader = {
        let loader = library_loader::LibraryLoader::new(&std::env::current_exe().unwrap(), false);
        assert!(loader.load());
        mac::setup();
        loader
    };
    api_hash(sys::CEF_API_VERSION_LAST, 0);
    let code = execute_process(Some(args), None, sandbox);
    if code >= 0 {
        return code;
    }
    let profile = profile_directory();
    let Ok(port) = std::env::var("HESWE_DASHBOARD_PORT")
        .unwrap_or_default()
        .parse::<u16>()
    else {
        eprintln!("Launch with npm run dev:desktop or npm run start:desktop.");
        return 1;
    };
    START.set(format!("http://127.0.0.1:{port}/")).unwrap();
    let cache = profile.join("Chromium").to_string_lossy().into_owned();
    let settings = Settings {
        root_cache_path: cache.as_str().into(),
        cache_path: cache.as_str().into(),
        ..Default::default()
    };
    let mut app = window::AiApp::new();
    if initialize(Some(args), Some(&settings), Some(&mut app), sandbox) != 1 {
        return 1;
    }
    run_message_loop();
    shutdown();
    0
}

#[cfg(target_os = "windows")]
#[unsafe(no_mangle)]
pub extern "C" fn RunWinMain(
    instance: sys::HINSTANCE,
    _cmd: *const u8,
    _show: i32,
    sandbox: *mut u8,
) -> i32 {
    run(&MainArgs { instance }, sandbox)
}
