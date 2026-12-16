#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// Le programme du bureau : tout est dans lib.rs, que l'application Android charge aussi.
fn main() {
    printforge_lib::run()
}
