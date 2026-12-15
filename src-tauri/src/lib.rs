//! Backend fino: E/S de arquivos e arquivos abertos pelo Finder ou pelo Explorador.
//! Toda a matemática roda no webview (Giac em WASM).

use std::fs;
use std::path::Path;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Extensões que o app abre (as do `bundle.fileAssociations`).
const WORKSHEET_EXTENSIONS: [&str; 4] = ["vws", "cws", "mws", "mw"];

/// Arquivos recebidos do sistema (duplo clique em .vws) antes de a interface pedir.
#[derive(Default)]
struct OpenedFiles(Mutex<Vec<String>>);

/// Lê um arquivo de texto (worksheet .vws ou .mws).
#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

/// Lê um arquivo como bytes (a interface decodifica: .mws antigos são Windows-1252).
#[tauri::command]
fn read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| format!("{path}: {e}"))
}

/// Grava um arquivo de texto de forma atômica (arquivo temporário + rename).
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    let tmp = format!("{path}.tmp-vieta");
    fs::write(&tmp, contents).map_err(|e| format!("{tmp}: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("{path}: {e}"))
}

/// Grava bytes (imagem PNG de um gráfico) de forma atômica.
#[tauri::command]
fn write_file_bytes(path: String, contents: Vec<u8>) -> Result<(), String> {
    let tmp = format!("{path}.tmp-vieta");
    fs::write(&tmp, contents).map_err(|e| format!("{tmp}: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("{path}: {e}"))
}

/// Se o arquivo existe: a interface pergunta antes de sobrescrever um nome que ela completou.
#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

/// Dentro de um snap o `HOME` é uma pasta própria dele; a do usuário vem em `SNAP_REAL_HOME`.
#[tauri::command]
fn snap_real_home() -> Option<String> {
    std::env::var("SNAP_REAL_HOME").ok()
}

/// Worksheets numa linha de comando: no Windows o duplo clique e o "Abrir com" chegam assim.
/// O primeiro argumento é o programa; `cwd` completa os caminhos relativos.
#[cfg_attr(target_os = "macos", allow(dead_code))]
fn worksheet_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| {
            let ext = Path::new(a).extension().and_then(|e| e.to_str());
            ext.is_some_and(|e| WORKSHEET_EXTENSIONS.iter().any(|w| e.eq_ignore_ascii_case(w)))
        })
        .map(|a| cwd.join(a).to_string_lossy().into_owned())
        .collect()
}

/// Guarda os arquivos para a interface pedir no boot e avisa se ela já estiver rodando.
fn open_files(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    app.state::<OpenedFiles>().0.lock().unwrap().extend(paths.clone());
    let _ = app.emit("open-files", paths);
}

/// Devolve (e esvazia) a lista de arquivos abertos pelo sistema.
#[tauri::command]
fn take_opened_files(state: tauri::State<OpenedFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // tem de ser o primeiro plugin: um segundo duplo clique abre uma aba na janela que já existe
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        open_files(app, worksheet_args(args, Path::new(&cwd)));
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    builder
        .manage(OpenedFiles::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![read_text_file, read_file_bytes, write_text_file, write_file_bytes, path_exists, snap_real_home, take_opened_files])
        .setup(|app| {
            // no macOS os arquivos chegam por RunEvent::Opened
            #[cfg(not(target_os = "macos"))]
            {
                let args = std::env::args_os().map(|a| a.to_string_lossy().into_owned());
                let cwd = std::env::current_dir().unwrap_or_default();
                open_files(app.handle(), worksheet_args(args, &cwd));
            }
            #[cfg(target_os = "macos")]
            let _ = app;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Vieta")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let paths: Vec<String> = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                open_files(app, paths);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::worksheet_args;
    use std::path::Path;

    #[test]
    fn so_worksheets_e_com_caminho_completo() {
        let cwd = Path::new(if cfg!(windows) { r"C:\aulas" } else { "/aulas" });
        let full = if cfg!(windows) { r"D:\x\b.MWS" } else { "/x/b.MWS" };
        let args = ["vieta.exe", "a.vws", full, "--flag", "foto.png", "sem-extensao"].map(String::from);
        let got = worksheet_args(args, cwd);
        assert_eq!(got, [cwd.join("a.vws").to_string_lossy().into_owned(), full.to_string()]);
    }
}
