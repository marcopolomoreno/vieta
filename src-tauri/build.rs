fn main() {
    // o tauri_build não refaz o recurso do executável quando só o ícone muda
    println!("cargo:rerun-if-changed=icons/icon.ico");
    tauri_build::build()
}
