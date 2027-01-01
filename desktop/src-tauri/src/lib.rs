use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Utc;
use rusqlite::{
    types::{Value as SqlValue, ValueRef},
    Connection,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    net::{SocketAddr, TcpStream, ToSocketAddrs},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, Wry,
};
use tauri_plugin_updater::UpdaterExt;

/// Standard ESC/POS cash drawer kick pulse (Pin 2, 50ms on, 500ms off).
const CASH_DRAWER_KICK_BYTES: [u8; 5] = [0x1B, 0x70, 0x00, 0x19, 0xFA];

struct DbState {
    conn: Mutex<Connection>,
    db_path: PathBuf,
    app_data_dir: PathBuf,
}

struct HttpState {
    client: reqwest::Client,
}

struct TrayMenuState {
    install_item: MenuItem<Wry>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DesktopUpdateStatus {
    available: bool,
    current_version: String,
    version: Option<String>,
    notes: Option<String>,
    pub_date: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DesktopUpdateProgress {
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    percent: Option<u8>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopUpdateInstallResult {
    installed: bool,
    version: String,
    backup_path: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopApiRequest {
    url: String,
    method: String,
    headers: std::collections::HashMap<String, String>,
    data: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopApiResponse {
    status: u16,
    data: String,
    headers: std::collections::HashMap<String, String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SqliteExecResult {
    rows_affected: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackupResult {
    backup_path: String,
    bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DesktopPrinterInfo {
    name: String,
    is_default: bool,
    port_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EscPosPrintRequest {
    printer_name: Option<String>,
    network_host: Option<String>,
    network_port: Option<u16>,
    raw_base64: String,
    open_cash_drawer: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PrintResult {
    ok: bool,
    bytes_written: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DrawerResult {
    ok: bool,
}

fn json_to_sql_value(value: &serde_json::Value) -> SqlValue {
    match value {
        serde_json::Value::Null => SqlValue::Null,
        serde_json::Value::Bool(b) => SqlValue::Integer(if *b { 1 } else { 0 }),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                SqlValue::Integer(i)
            } else if let Some(f) = n.as_f64() {
                SqlValue::Real(f)
            } else {
                SqlValue::Text(n.to_string())
            }
        }
        serde_json::Value::String(s) => SqlValue::Text(s.clone()),
        serde_json::Value::Array(_) | serde_json::Value::Object(_) => {
            SqlValue::Text(value.to_string())
        }
    }
}

fn sql_ref_to_json(val: ValueRef<'_>) -> serde_json::Value {
    match val {
        ValueRef::Null => serde_json::Value::Null,
        ValueRef::Integer(i) => serde_json::json!(i),
        ValueRef::Real(f) => serde_json::json!(f),
        ValueRef::Text(bytes) => serde_json::Value::String(String::from_utf8_lossy(bytes).into_owned()),
        ValueRef::Blob(bytes) => serde_json::Value::String(BASE64.encode(bytes)),
    }
}

fn open_pos_sqlite(db_path: &Path) -> Result<Connection, String> {
    if let Some(parent) = db_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create DB directory: {e}"))?;
    }
    let conn = Connection::open(db_path).map_err(|e| format!("Failed to open SQLite DB: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = FULL;
         PRAGMA busy_timeout = 5000;
         PRAGMA foreign_keys = ON;",
    )
    .map_err(|e| format!("Failed to configure SQLite PRAGMAs: {e}"))?;
    Ok(conn)
}

#[tauri::command]
fn off01_get_device_fingerprint(state: State<'_, DbState>) -> Result<String, String> {
    let salt_path = state.app_data_dir.join("device_identity_seed.txt");
    let seed = if salt_path.exists() {
        fs::read_to_string(&salt_path)
            .map_err(|e| format!("Failed to read device identity seed: {e}"))?
            .trim()
            .to_string()
    } else {
        let now_nanos = Utc::now().timestamp_nanos_opt().unwrap_or_default();
        let pid = std::process::id();
        let host = std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .unwrap_or_else(|_| "ozzyl-counter".to_string());
        let user = std::env::var("USERNAME")
            .or_else(|_| std::env::var("USER"))
            .unwrap_or_else(|_| "pos-user".to_string());
        let mut init_hasher = Sha256::new();
        init_hasher.update(format!("{host}|{user}|{pid}|{now_nanos}|ozzyl-off01"));
        let generated = format!("{:x}", init_hasher.finalize());
        fs::create_dir_all(&state.app_data_dir)
            .map_err(|e| format!("Failed to create app data dir: {e}"))?;
        fs::write(&salt_path, &generated)
            .map_err(|e| format!("Failed to persist device identity seed: {e}"))?;
        generated
    };

    let os_label = std::env::consts::OS;
    let arch_label = std::env::consts::ARCH;
    let mut hasher = Sha256::new();
    hasher.update(format!("ozzyl-pos-v1|{os_label}|{arch_label}|{seed}"));
    Ok(format!("win-{:x}", hasher.finalize()))
}

#[tauri::command]
fn off01_sqlite_exec(
    state: State<'_, DbState>,
    sql: String,
    params: Option<Vec<serde_json::Value>>,
) -> Result<SqliteExecResult, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "SQLite connection lock poisoned".to_string())?;
    let bound: Vec<SqlValue> = params
        .unwrap_or_default()
        .iter()
        .map(json_to_sql_value)
        .collect();
    let rows_affected = conn
        .execute(&sql, rusqlite::params_from_iter(bound.iter()))
        .map_err(|e| format!("SQLite exec error: {e}"))?;
    Ok(SqliteExecResult { rows_affected })
}

#[tauri::command]
fn off01_sqlite_query(
    state: State<'_, DbState>,
    sql: String,
    params: Option<Vec<serde_json::Value>>,
) -> Result<Vec<serde_json::Value>, String> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| "SQLite connection lock poisoned".to_string())?;
    let bound: Vec<SqlValue> = params
        .unwrap_or_default()
        .iter()
        .map(json_to_sql_value)
        .collect();
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("SQLite prepare error: {e}"))?;
    let col_names: Vec<String> = stmt
        .column_names()
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    let mut rows = stmt
        .query(rusqlite::params_from_iter(bound.iter()))
        .map_err(|e| format!("SQLite query error: {e}"))?;

    let mut out = Vec::new();
    while let Some(row) = rows
        .next()
        .map_err(|e| format!("SQLite row iteration error: {e}"))?
    {
        let mut obj = serde_json::Map::with_capacity(col_names.len());
        for (idx, col) in col_names.iter().enumerate() {
            let val_ref = row
                .get_ref(idx)
                .map_err(|e| format!("SQLite column read error ({col}): {e}"))?;
            obj.insert(col.clone(), sql_ref_to_json(val_ref));
        }
        out.push(serde_json::Value::Object(obj));
    }
    Ok(out)
}

#[tauri::command]
fn off01_backup_local_db(state: State<'_, DbState>) -> Result<BackupResult, String> {
    let backups_dir = state.app_data_dir.join("backups");
    fs::create_dir_all(&backups_dir)
        .map_err(|e| format!("Failed to create backups directory: {e}"))?;

    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ");
    let backup_file = backups_dir.join(format!("ozzyl_pos_offline_{stamp}.db"));
    let backup_str = backup_file.to_string_lossy().replace('\'', "''");

    {
        let conn = state
            .conn
            .lock()
            .map_err(|_| "SQLite connection lock poisoned".to_string())?;
        // VACUUM INTO creates a consistent transactional snapshot even in WAL mode.
        conn.execute(&format!("VACUUM INTO '{backup_str}'"), [])
            .map_err(|e| format!("SQLite hot backup failed: {e}"))?;
    }

    let bytes = fs::metadata(&backup_file)
        .map(|m| m.len())
        .unwrap_or_else(|_| fs::metadata(&state.db_path).map(|m| m.len()).unwrap_or(0));

    Ok(BackupResult {
        backup_path: backup_file.to_string_lossy().into_owned(),
        bytes,
    })
}

fn send_escpos_tcp(host: &str, port: u16, bytes: &[u8]) -> Result<usize, String> {
    let target = format!("{host}:{port}");
    let addr: SocketAddr = target
        .to_socket_addrs()
        .map_err(|e| format!("Invalid printer host '{target}': {e}"))?
        .next()
        .ok_or_else(|| format!("Could not resolve printer host '{target}'"))?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(5))
        .map_err(|e| format!("Failed to connect to LAN thermal printer {target}: {e}"))?;
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .map_err(|e| format!("Failed to set TCP write timeout: {e}"))?;
    stream
        .write_all(bytes)
        .map_err(|e| format!("Failed writing ESC/POS bytes to {target}: {e}"))?;
    stream
        .flush()
        .map_err(|e| format!("Failed flushing ESC/POS stream to {target}: {e}"))?;
    Ok(bytes.len())
}

#[cfg(windows)]
mod win_spooler {
    use super::DesktopPrinterInfo;
    use std::{
        ffi::OsStr,
        os::windows::{ffi::OsStrExt, process::CommandExt},
        process::Command,
        ptr,
    };

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    #[repr(C)]
    struct DocInfo1W {
        doc_name: *const u16,
        output_file: *const u16,
        datatype: *const u16,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(
            printer_name: *const u16,
            handle: *mut *mut std::ffi::c_void,
            defaults: *mut std::ffi::c_void,
        ) -> i32;
        fn StartDocPrinterW(
            handle: *mut std::ffi::c_void,
            level: u32,
            doc_info: *const DocInfo1W,
        ) -> u32;
        fn StartPagePrinter(handle: *mut std::ffi::c_void) -> i32;
        fn WritePrinter(
            handle: *mut std::ffi::c_void,
            buf: *const u8,
            buf_len: u32,
            written: *mut u32,
        ) -> i32;
        fn EndPagePrinter(handle: *mut std::ffi::c_void) -> i32;
        fn EndDocPrinter(handle: *mut std::ffi::c_void) -> i32;
        fn ClosePrinter(handle: *mut std::ffi::c_void) -> i32;
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn list_windows_printers() -> Result<Vec<DesktopPrinterInfo>, String> {
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-CimInstance Win32_Printer | Select-Object Name,Default,PortName | ConvertTo-Json -Compress",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed to query Windows printers: {e}"))?;

        if !output.status.success() {
            return Err(format!(
                "Windows printer query failed: {}",
                String::from_utf8_lossy(&output.stderr)
            ));
        }

        let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if raw.is_empty() {
            return Ok(Vec::new());
        }

        #[derive(serde::Deserialize)]
        struct RawWinPrinter {
            #[serde(rename = "Name")]
            name: String,
            #[serde(rename = "Default")]
            is_default: Option<bool>,
            #[serde(rename = "PortName")]
            port_name: Option<String>,
        }

        let parsed: Vec<RawWinPrinter> = if raw.starts_with('[') {
            serde_json::from_str(&raw).map_err(|e| format!("Printer JSON parse error: {e}"))?
        } else {
            vec![serde_json::from_str(&raw).map_err(|e| format!("Printer JSON parse error: {e}"))?]
        };

        Ok(parsed
            .into_iter()
            .map(|p| DesktopPrinterInfo {
                name: p.name,
                is_default: p.is_default.unwrap_or(false),
                port_name: p.port_name,
            })
            .collect())
    }

    pub fn write_raw_to_printer(printer_name: &str, bytes: &[u8]) -> Result<usize, String> {
        let wide_name = to_wide_null(printer_name);
        let wide_doc = to_wide_null("Ozzyl POS Receipt");
        let wide_raw = to_wide_null("RAW");

        unsafe {
            let mut handle: *mut std::ffi::c_void = ptr::null_mut();
            if OpenPrinterW(wide_name.as_ptr(), &mut handle, ptr::null_mut()) == 0 || handle.is_null() {
                return Err(format!("OpenPrinterW failed for '{printer_name}'"));
            }

            let doc_info = DocInfo1W {
                doc_name: wide_doc.as_ptr(),
                output_file: ptr::null(),
                datatype: wide_raw.as_ptr(),
            };

            let job_id = StartDocPrinterW(handle, 1, &doc_info);
            if job_id == 0 {
                ClosePrinter(handle);
                return Err(format!("StartDocPrinterW failed for '{printer_name}'"));
            }

            if StartPagePrinter(handle) == 0 {
                EndDocPrinter(handle);
                ClosePrinter(handle);
                return Err(format!("StartPagePrinter failed for '{printer_name}'"));
            }

            let mut written: u32 = 0;
            let ok = WritePrinter(handle, bytes.as_ptr(), bytes.len() as u32, &mut written);
            EndPagePrinter(handle);
            EndDocPrinter(handle);
            ClosePrinter(handle);

            if ok == 0 {
                return Err(format!("WritePrinter failed for '{printer_name}'"));
            }
            Ok(written as usize)
        }
    }
}

#[tauri::command]
fn off01_list_printers() -> Result<Vec<DesktopPrinterInfo>, String> {
    #[cfg(windows)]
    {
        win_spooler::list_windows_printers()
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

fn resolve_target_printer(requested: Option<String>) -> Result<String, String> {
    if let Some(name) = requested.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        return Ok(name);
    }
    let printers = off01_list_printers()?;
    if let Some(def) = printers.iter().find(|p| p.is_default) {
        return Ok(def.name.clone());
    }
    printers
        .into_iter()
        .next()
        .map(|p| p.name)
        .ok_or_else(|| "No installed printer found".to_string())
}

#[tauri::command]
fn off01_print_escpos_raw(request: EscPosPrintRequest) -> Result<PrintResult, String> {
    let mut payload = BASE64
        .decode(request.raw_base64.trim())
        .map_err(|e| format!("Invalid ESC/POS base64 payload: {e}"))?;

    if request.open_cash_drawer.unwrap_or(false) {
        payload.extend_from_slice(&CASH_DRAWER_KICK_BYTES);
    }

    if let Some(host) = request
        .network_host
        .map(|h| h.trim().to_string())
        .filter(|h| !h.is_empty())
    {
        let port = request.network_port.unwrap_or(9100);
        let bytes_written = send_escpos_tcp(&host, port, &payload)?;
        return Ok(PrintResult {
            ok: true,
            bytes_written,
        });
    }

    #[cfg(windows)]
    {
        let target = resolve_target_printer(request.printer_name)?;
        let bytes_written = win_spooler::write_raw_to_printer(&target, &payload)?;
        Ok(PrintResult {
            ok: true,
            bytes_written,
        })
    }

    #[cfg(not(windows))]
    {
        let _ = request.printer_name;
        Err("Local USB/Spooler RAW printing requires Windows; use networkHost for LAN TCP 9100 printing on non-Windows hosts.".to_string())
    }
}

#[tauri::command]
fn off01_open_cash_drawer(printer_name: Option<String>) -> Result<DrawerResult, String> {
    #[cfg(windows)]
    {
        let target = resolve_target_printer(printer_name)?;
        win_spooler::write_raw_to_printer(&target, &CASH_DRAWER_KICK_BYTES)?;
        Ok(DrawerResult { ok: true })
    }

    #[cfg(not(windows))]
    {
        let _ = printer_name;
        Err("Cash drawer kick via local Windows spooler requires Windows.".to_string())
    }
}

#[tauri::command]
async fn off01_api_request(
    http: State<'_, HttpState>,
    request: DesktopApiRequest,
) -> Result<DesktopApiResponse, String> {
    if !request.url.starts_with("https://billing.ozzyl.com/api/") {
        return Err("Only https://billing.ozzyl.com/api/ requests are permitted".to_string());
    }
    let method = reqwest::Method::from_bytes(request.method.trim().as_bytes())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;
    let mut builder = http
        .client
        .request(method, &request.url)
        .header("Origin", "https://billing.ozzyl.com")
        .header("Referer", "https://billing.ozzyl.com/");
    for (k, v) in request.headers {
        let lower = k.to_ascii_lowercase();
        if lower == "host" || lower == "origin" || lower == "referer" || lower == "cookie" {
            continue;
        }
        builder = builder.header(&k, v);
    }
    if let Some(body) = request.data {
        builder = builder.body(body);
    }
    let resp = builder
        .send()
        .await
        .map_err(|e| format!("Desktop HTTPS request failed: {e}"))?;
    let status = resp.status().as_u16();
    let mut headers = std::collections::HashMap::new();
    for (k, v) in resp.headers() {
        let name = k.as_str().to_ascii_lowercase();
        if name == "set-cookie" {
            continue;
        }
        if let Ok(val) = v.to_str() {
            headers.insert(name, val.to_string());
        }
    }
    let data = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading response body: {e}"))?;
    Ok(DesktopApiResponse {
        status,
        data,
        headers,
    })
}

fn backup_sqlite_db_inner(db: &DbState) -> Result<BackupResult, String> {
    let backups_dir = db.app_data_dir.join("backups");
    fs::create_dir_all(&backups_dir)
        .map_err(|e| format!("Failed to create backups directory: {e}"))?;

    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ");
    let backup_file = backups_dir.join(format!("ozzyl_pos_offline_{stamp}.db"));
    let backup_str = backup_file.to_string_lossy().replace('\'', "''");

    {
        let conn = db
            .conn
            .lock()
            .map_err(|_| "SQLite connection lock poisoned".to_string())?;
        conn.execute_batch(&format!("VACUUM INTO '{backup_str}';"))
            .map_err(|e| format!("SQLite backup failed: {e}"))?;
    }

    let bytes = fs::metadata(&backup_file).map(|m| m.len()).unwrap_or(0);
    Ok(BackupResult {
        backup_path: backup_file.to_string_lossy().into_owned(),
        bytes,
    })
}

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

async fn perform_update_check(app: &AppHandle) -> Result<DesktopUpdateStatus, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let updater = app
        .updater()
        .map_err(|e| format!("Updater initialization failed: {e}"))?;
    match updater.check().await {
        Ok(Some(update)) => {
            let status = DesktopUpdateStatus {
                available: true,
                current_version,
                version: Some(update.version.clone()),
                notes: update.body.clone(),
                pub_date: update.date.map(|d| d.to_string()),
            };
            if let Some(tray_state) = app.try_state::<TrayMenuState>() {
                let _ = tray_state
                    .install_item
                    .set_text(format!("আপডেট ইনস্টল করুন (v{})", update.version));
                let _ = tray_state.install_item.set_enabled(true);
            }
            if let Some(tray) = app.tray_by_id("ozzyl-pos-tray") {
                let _ = tray.set_tooltip(Some(format!(
                    "Ozzyl Billing POS — নতুন আপডেট পাওয়া গেছে (v{})",
                    update.version
                )));
            }
            let _ = app.emit("off01://update-status", &status);
            Ok(status)
        }
        Ok(None) => {
            let status = DesktopUpdateStatus {
                available: false,
                current_version,
                version: None,
                notes: None,
                pub_date: None,
            };
            if let Some(tray_state) = app.try_state::<TrayMenuState>() {
                let _ = tray_state.install_item.set_text("সফটওয়্যার আপ-টু-ডেট আছে");
                let _ = tray_state.install_item.set_enabled(false);
            }
            let _ = app.emit("off01://update-status", &status);
            Ok(status)
        }
        Err(e) => Err(format!("Update check failed: {e}")),
    }
}

async fn perform_update_install(app: &AppHandle) -> Result<DesktopUpdateInstallResult, String> {
    let backup_path = app
        .try_state::<DbState>()
        .and_then(|db| backup_sqlite_db_inner(&db).ok())
        .map(|b| b.backup_path);

    let updater = app
        .updater()
        .map_err(|e| format!("Updater initialization failed: {e}"))?;
    let update = updater
        .check()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?
        .ok_or_else(|| "No update available".to_string())?;

    let target_version = update.version.clone();
    let app_for_progress = app.clone();
    let mut downloaded: u64 = 0;

    update
        .download_and_install(
            move |chunk_length, content_length| {
                downloaded = downloaded.saturating_add(chunk_length as u64);
                let percent = content_length
                    .filter(|&total| total > 0)
                    .map(|total| ((downloaded.saturating_mul(100)) / total).min(100) as u8);
                let _ = app_for_progress.emit(
                    "off01://update-progress",
                    DesktopUpdateProgress {
                        downloaded_bytes: downloaded,
                        total_bytes: content_length,
                        percent,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|e| format!("Update install failed: {e}"))?;

    let result = DesktopUpdateInstallResult {
        installed: true,
        version: target_version,
        backup_path,
    };

    // Trigger clean restart so the newly installed version launches immediately.
    let app_for_restart = app.clone();
    tauri::async_runtime::spawn(async move {
        std::thread::sleep(Duration::from_millis(400));
        app_for_restart.restart();
    });

    Ok(result)
}

#[tauri::command]
fn off01_get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn off01_check_update(app: AppHandle) -> Result<DesktopUpdateStatus, String> {
    perform_update_check(&app).await
}

#[tauri::command]
async fn off01_install_update(app: AppHandle) -> Result<DesktopUpdateInstallResult, String> {
    perform_update_install(&app).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .cookie_store(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .expect("failed to initialize desktop HTTPS client");

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(HttpState {
            client: http_client,
        })
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_local_data_dir()
                .map_err(|e| format!("Failed to resolve app_local_data_dir: {e}"))?;
            let db_path = app_data_dir.join("ozzyl_pos_offline.db");
            let conn = open_pos_sqlite(&db_path)?;
            app.manage(DbState {
                conn: Mutex::new(conn),
                db_path,
                app_data_dir,
            });

            // Build native Windows System Tray with 1-click Update Check & Install
            let open_item = MenuItem::with_id(app, "open", "Ozzyl POS খুলুন", true, None::<&str>)?;
            let check_item =
                MenuItem::with_id(app, "check_update", "আপডেট চেক করুন", true, None::<&str>)?;
            let install_item = MenuItem::with_id(
                app,
                "install_update",
                "সফটওয়্যার আপ-টু-ডেট আছে",
                false,
                None::<&str>,
            )?;
            let quit_item =
                MenuItem::with_id(app, "quit", "সফটওয়্যার বন্ধ করুন", true, None::<&str>)?;

            let menu = Menu::with_items(app, &[&open_item, &check_item, &install_item, &quit_item])?;
            app.manage(TrayMenuState { install_item });

            let mut tray_builder = TrayIconBuilder::with_id("ozzyl-pos-tray")
                .menu(&menu)
                .tooltip(format!("Ozzyl Billing POS v{}", env!("CARGO_PKG_VERSION")))
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        focus_main_window(tray.app_handle());
                    }
                })
                .on_menu_event(|app_handle, event| match event.id.as_ref() {
                    "open" => focus_main_window(app_handle),
                    "check_update" => {
                        let handle = app_handle.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = perform_update_check(&handle).await;
                        });
                    }
                    "install_update" => {
                        focus_main_window(app_handle);
                        let handle = app_handle.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = perform_update_install(&handle).await;
                        });
                    }
                    "quit" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;

            // Silent background update check 5 seconds after launch
            let startup_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                std::thread::sleep(Duration::from_secs(5));
                let _ = perform_update_check(&startup_handle).await;
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            off01_api_request,
            off01_get_app_version,
            off01_check_update,
            off01_install_update,
            off01_get_device_fingerprint,
            off01_sqlite_exec,
            off01_sqlite_query,
            off01_backup_local_db,
            off01_list_printers,
            off01_print_escpos_raw,
            off01_open_cash_drawer,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Ozzyl Billing POS desktop application");
}
