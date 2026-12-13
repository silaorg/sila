// CEF requires the NSApplication subclass to track nested sendEvent calls.
use cef::application_mac::{CefAppProtocol, CrAppControlProtocol, CrAppProtocol};
use objc2::{
    DefinedClass, MainThreadMarker, define_class, extern_methods, msg_send,
    rc::Retained,
    runtime::{AnyObject, Bool},
    sel,
};
use objc2_app_kit::{NSApplication, NSEvent, NSEventModifierFlags as Mod, NSMenu, NSMenuItem};
use objc2_foundation::NSString;
use std::cell::Cell;

const COMMANDS: &[(&str, &str, &str, &str, Mod)] = &[
    ("View", "Actual Size", "reset-zoom", "0", Mod::empty()),
    ("View", "Zoom In", "zoom-in", "=", Mod::empty()),
    ("View", "Zoom Out", "zoom-out", "-", Mod::empty()),
    (
        "View",
        "Toggle Full Screen",
        "fullscreen",
        "f",
        Mod::Control,
    ),
];

#[derive(Default)]
pub struct EventState {
    sending: Cell<Bool>,
}
define_class!(
    #[unsafe(super(NSApplication))]
    #[ivars=EventState]
    struct AiApplication;
    impl AiApplication {
        #[unsafe(method(sendEvent:))]
        unsafe fn send_event(&self, event: &NSEvent) {
            let previous = self.ivars().sending.replace(Bool::YES);
            let _: () = msg_send![super(self),sendEvent:event];
            self.ivars().sending.set(previous);
        }
        #[unsafe(method(aiMenu:))]
        fn ai_menu(&self, sender: &NSMenuItem) {
            if let Some((_, _, command, _, _)) = COMMANDS.get(sender.tag() as usize) {
                match *command {
                    "reset-zoom" => crate::window::zoom(cef::ZoomCommand::RESET),
                    "zoom-in" => crate::window::zoom(cef::ZoomCommand::IN),
                    "zoom-out" => crate::window::zoom(cef::ZoomCommand::OUT),
                    "fullscreen" => { if let Some(window) = AiApplication::shared().keyWindow() { window.toggleFullScreen(None); } },
                    _ => unreachable!(),
                }
            }
        }
        #[unsafe(method(terminate:))]
        unsafe fn terminate(&self, _sender: Option<&AnyObject>) {
            crate::window::close();
        }
    }
    unsafe impl CrAppProtocol for AiApplication {
        #[unsafe(method(isHandlingSendEvent))]
        unsafe fn handling(&self) -> Bool {
            self.ivars().sending.get()
        }
    }
    unsafe impl CrAppControlProtocol for AiApplication {
        #[unsafe(method(setHandlingSendEvent:))]
        unsafe fn set_handling(&self, value: Bool) {
            self.ivars().sending.set(value);
        }
    }
    unsafe impl CefAppProtocol for AiApplication {}
);
impl AiApplication {
    extern_methods! {
        #[unsafe(method(sharedApplication))]
        fn shared() -> Retained<Self>;
    }
}
pub fn setup() {
    let _ = AiApplication::shared();
}
pub fn install_menu() {
    let mtm = MainThreadMarker::new().unwrap();
    let bar = NSMenu::new(mtm);
    for (title, items) in [
        ("Heswe AI", vec![("Quit Heswe AI", sel!(terminate:), "q")]),
        (
            "Edit",
            vec![
                ("Undo", sel!(undo:), "z"),
                ("Redo", sel!(redo:), "Z"),
                ("Cut", sel!(cut:), "x"),
                ("Copy", sel!(copy:), "c"),
                ("Paste", sel!(paste:), "v"),
                ("Select All", sel!(selectAll:), "a"),
            ],
        ),
        ("View", vec![]),
        (
            "Window",
            vec![
                ("Minimize", sel!(performMiniaturize:), "m"),
                ("Zoom", sel!(performZoom:), ""),
                ("Close Window", sel!(performClose:), ""),
            ],
        ),
    ] {
        let item = NSMenuItem::new(mtm);
        let menu = NSMenu::new(mtm);
        menu.setTitle(&NSString::from_str(title));
        for (name, action, key) in items {
            unsafe {
                menu.addItemWithTitle_action_keyEquivalent(
                    &NSString::from_str(name),
                    Some(action),
                    &NSString::from_str(key),
                );
            }
        }
        for (index, &(section, name, _, key, modifiers)) in COMMANDS.iter().enumerate() {
            if section == title {
                let entry = unsafe {
                    menu.addItemWithTitle_action_keyEquivalent(
                        &NSString::from_str(name),
                        Some(sel!(aiMenu:)),
                        &NSString::from_str(key),
                    )
                };
                entry.setTag(index as isize);
                entry.setKeyEquivalentModifierMask(Mod::Command | modifiers);
            }
        }
        item.setSubmenu(Some(&menu));
        bar.addItem(&item);
    }
    AiApplication::shared().setMainMenu(Some(&bar));
}
