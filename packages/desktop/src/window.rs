use crate::START;
use cef::*;
use std::cell::RefCell;

thread_local! {
    static WINDOW: RefCell<Option<Window>> = const { RefCell::new(None) };
    static BROWSER: RefCell<Option<Browser>> = const { RefCell::new(None) };
}

fn current() -> Option<Window> {
    WINDOW.with_borrow(Clone::clone)
}

#[cfg(target_os = "macos")]
pub fn close() {
    if let Some(window) = current() {
        window.close();
    }
}

fn sync_chrome(window: &Window) {
    if let Some(browser) = BROWSER.with_borrow(Clone::clone)
        && let Some(frame) = browser.main_frame()
        && let Some(host) = browser.host()
    {
        let script = format!(
            "document.documentElement.classList.toggle('ai-fullscreen', {});document.documentElement.style.setProperty('--ai-zoom', '{}')",
            window.is_fullscreen() == 1,
            1.2_f64.powf(host.zoom_level())
        );
        frame.execute_java_script(Some(&script.as_str().into()), None, 0);
    }
}

#[cfg(target_os = "macos")]
pub fn zoom(command: ZoomCommand) {
    if let Some(host) = BROWSER.with_borrow(Clone::clone).and_then(|b| b.host()) {
        host.zoom(command);
        if let Some(window) = current() {
            sync_chrome(&window);
        }
    }
}

wrap_app! {
    pub struct AiApp;
    impl App {
        fn on_before_command_line_processing(
            &self,
            _process: Option<&CefString>,
            line: Option<&mut CommandLine>,
        ) {
            if let Some(line) = line {
                // All windows use one trusted origin.
                let disabled = CefString::from(&line.switch_value(Some(&"disable-features".into()))).to_string();
                let features = [disabled.as_str(), "SpareRendererForSitePerProcess", "DeferRendererTasksAfterInput"]
                    .into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join(",");
                line.append_switch_with_value(Some(&"disable-features".into()), Some(&features.as_str().into()));
                // Chromium samples its own stacks during ordinary launches. Allow
                // maintainers to opt in explicitly when collecting profiles.
                if line.has_switch(Some(&"start-stack-profiler".into())) == 0 {
                    line.append_switch(Some(&"disable-stack-profiler".into()));
                }
            }
        }
        fn browser_process_handler(&self) -> Option<BrowserProcessHandler> {
            Some(StartBrowser::new())
        }
    }
}
wrap_browser_process_handler! {
    struct StartBrowser;
    impl BrowserProcessHandler {
        fn on_context_initialized(&self) {
            let view = browser_view_create(
                Some(&mut AiClient::new()),
                Some(&START.get().unwrap().as_str().into()),
                Some(&BrowserSettings::default()), None, None, Some(&mut AiView::new())
            ).expect("Cannot create the AI browser");
            let mut delegate = AiWindow::new(RefCell::new(Some(view.clone())));
            let window = window_create_top_level(Some(&mut delegate)).expect("Cannot create the AI window");
            WINDOW.with_borrow_mut(|w| *w = Some(window));
            view.request_focus();
            #[cfg(target_os = "macos")]
            crate::mac::install_menu();
        }
    }
}
wrap_browser_view_delegate! {
    struct AiView {}
    impl ViewDelegate {}
    impl BrowserViewDelegate {
        fn browser_runtime_style(&self) -> RuntimeStyle {
            RuntimeStyle::ALLOY
        }
    }
}

wrap_window_delegate! {
    struct AiWindow { view: RefCell<Option<BrowserView>> }
    impl ViewDelegate {
        fn minimum_size(&self, _view: Option<&mut View>) -> Size {
            Size { width: 380, height: 440 }
        }
    }
    impl PanelDelegate {}
    impl WindowDelegate {
        fn can_resize(&self, _window: Option<&mut Window>) -> i32 { 1 }
        fn can_maximize(&self, _window: Option<&mut Window>) -> i32 { 1 }
        fn can_minimize(&self, _window: Option<&mut Window>) -> i32 { 1 }
        fn is_frameless(&self, _window: Option<&mut Window>) -> i32 {
            i32::from(cfg!(target_os = "macos"))
        }
        fn with_standard_window_buttons(&self, _window: Option<&mut Window>) -> i32 { 1 }
        fn titlebar_height(&self, _window: Option<&mut Window>, height: Option<&mut f32>) -> i32 {
            if cfg!(target_os = "macos") && let Some(height) = height {
                *height = 44.;
                return 1;
            }
            0
        }
        fn accepts_first_mouse(&self, _window: Option<&mut Window>) -> State { State::ENABLED }
        fn on_window_fullscreen_transition(&self, w: Option<&mut Window>, completed: i32) {
            if completed == 1 && let Some(w) = w { sync_chrome(w); }
        }
        fn window_runtime_style(&self) -> RuntimeStyle {
            RuntimeStyle::ALLOY
        }
        fn on_window_created(&self, window: Option<&mut Window>) {
            if let (Some(w), Some(v)) = (window, self.view.borrow().as_ref()) {
                w.add_child_view(Some(&mut View::from(v)));

                w.set_title(Some(&"Heswe AI".into()));
                w.center_window(Some(&Size { width: 1180, height: 780 }));
                w.show();
            }
        }
        fn can_close(&self, _window: Option<&mut Window>) -> i32 {
            BROWSER.with_borrow(Clone::clone).and_then(|b| b.host()).map_or(1, |h| h.try_close_browser())
        }
        fn on_window_destroyed(&self, _window: Option<&mut Window>) {
            self.view.borrow_mut().take();
            WINDOW.with_borrow_mut(Option::take);
        }
    }
}
wrap_client! {
    struct AiClient;
    impl Client {
        fn download_handler(&self) -> Option<DownloadHandler> { Some(Downloads::new()) }
        fn drag_handler(&self) -> Option<DragHandler> { Some(WindowDrag::new()) }
        fn load_handler(&self) -> Option<LoadHandler> { Some(LoadLog::new()) }
        fn life_span_handler(&self) -> Option<LifeSpanHandler> { Some(Lifetime::new()) }
        fn request_handler(&self) -> Option<RequestHandler> { Some(Navigation::new()) }
        fn permission_handler(&self) -> Option<PermissionHandler> { Some(DenyPermissions::new()) }
    }
}

// Use the system save dialog for files fetched from the workspace API.
wrap_download_handler! {
    struct Downloads;
    impl DownloadHandler {
        fn can_download(&self, _browser: Option<&mut Browser>, url: Option<&CefString>, _method: Option<&CefString>) -> i32 {
            i32::from(url.is_some_and(|url| is_app_url(&url.to_string(), START.get().unwrap())))
        }
        fn on_before_download(&self, _browser: Option<&mut Browser>, _item: Option<&mut DownloadItem>,
            _name: Option<&CefString>, callback: Option<&mut BeforeDownloadCallback>) -> i32 {
            if let Some(callback) = callback { callback.cont(None, 1); }
            1
        }
    }
}

wrap_permission_handler! {
    struct DenyPermissions;
    impl PermissionHandler {
        fn on_show_permission_prompt(&self, _browser: Option<&mut Browser>, _id: u64,
            _origin: Option<&CefString>, _permissions: u32, callback: Option<&mut PermissionPromptCallback>) -> i32 {
            if let Some(callback) = callback { callback.cont(PermissionRequestResult::DENY); }
            1
        }
    }
}
wrap_drag_handler! {
    struct WindowDrag;
    impl DragHandler {
        fn on_draggable_regions_changed(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, regions: Option<&[DraggableRegion]>) {
            if cfg!(target_os = "macos") && frame.is_some_and(|f| f.is_main() == 1)
                && let Some(w) = current() {
                w.set_draggable_regions(regions);
            }
        }
    }
}
// Only an explicit link from the active app may leave its reserved origin.
fn open_link(frame: Option<&Frame>, url: Option<&CefString>, gesture: i32) {
    if gesture != 1
        || !frame.is_some_and(|f| {
            f.is_main() == 1
                && is_app_url(&CefString::from(&f.url()).to_string(), START.get().unwrap())
        })
    {
        return;
    }
    let Some(url) = url else {
        return;
    };
    let mut parts = Urlparts::default();
    if parse_url(Some(url), Some(&mut parts)) != 1
        || !matches!(
            parts.scheme.to_string().as_str(),
            "https" | "http" | "mailto"
        )
        || is_app_url(&parts.spec.to_string(), START.get().unwrap())
    {
        return;
    }
    let url = parts.spec.to_string();
    #[cfg(target_os = "macos")]
    if let Some(url) =
        objc2_foundation::NSURL::URLWithString(&objc2_foundation::NSString::from_str(&url))
    {
        objc2_app_kit::NSWorkspace::sharedWorkspace().openURL(&url);
    }
    #[cfg(target_os = "linux")]
    std::thread::spawn(move || {
        let _ = std::process::Command::new("xdg-open").arg(url).status();
    });
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        let target: Vec<u16> = url.encode_utf16().chain([0]).collect();
        unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                std::ptr::null(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            );
        }
    }
}

// Both URLs are Chromium-canonicalized. The trailing slash delimits the port.
fn is_app_url(url: &str, start: &str) -> bool {
    url.starts_with(start)
}

wrap_request_handler! {
    struct Navigation;
    impl RequestHandler {
        fn on_before_browse(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            request: Option<&mut Request>,
            gesture: i32,
            _redirect: i32,
        ) -> i32 {
            let url = request.map(|r| CefString::from(&r.url()));

            if url.as_ref().is_some_and(|u| is_app_url(&u.to_string(), START.get().unwrap())) {
                return 0;
            }
            if _redirect == 0 { open_link(frame.as_deref(), url.as_ref(), gesture); }
            1
        }
        fn on_open_urlfrom_tab(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            url: Option<&CefString>,
            _where: WindowOpenDisposition,
            gesture: i32,
        ) -> i32 {
            open_link(frame.as_deref(), url, gesture);
            1
        }
    }
}
wrap_life_span_handler! {
    struct Lifetime;
    impl LifeSpanHandler {
        fn on_after_created(&self, browser: Option<&mut Browser>) {
            BROWSER.with_borrow_mut(|b| *b = browser.cloned());
        }
        fn on_before_close(&self, _browser: Option<&mut Browser>) {
            BROWSER.with_borrow_mut(Option::take);
            quit_message_loop();
        }
        fn on_before_popup(
            &self,
            _browser: Option<&mut Browser>,
            frame: Option<&mut Frame>,
            _id: i32,
            url: Option<&CefString>,
            _name: Option<&CefString>,
            _where: WindowOpenDisposition,
            gesture: i32,
            _features: Option<&PopupFeatures>,
            _info: Option<&mut WindowInfo>,
            _client: Option<&mut Option<Client>>,
            _settings: Option<&mut BrowserSettings>,
            _extra: Option<&mut Option<DictionaryValue>>,
            _js: Option<&mut i32>,
        ) -> i32 {
            open_link(frame.as_deref(), url, gesture);
            1
        }
    }
}

wrap_load_handler! {
    struct LoadLog;
    impl LoadHandler {
        fn on_load_end(&self, _browser: Option<&mut Browser>, frame: Option<&mut Frame>, _status: i32) {
            if frame.is_some_and(|f| f.is_main() == 1) && let Some(w) = current() { sync_chrome(&w); }
        }
        fn on_load_error(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            code: Errorcode,
            text: Option<&CefString>,
            _url: Option<&CefString>,
        ) {
            eprintln!("page error {code:?} {:?}", text.map(|s| s.to_string()));
        }
    }
}
