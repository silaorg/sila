fn main() {
    std::process::exit(ai_host::run(
        cef::args::Args::new().as_main_args(),
        std::ptr::null_mut(),
    ))
}
