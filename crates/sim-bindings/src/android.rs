use jni::{
    JNIEnv,
    objects::{JClass, JString},
    sys::jstring,
};
use std::path::Path;

fn dispatch(domain: &str, input: &str, root: &str) -> crate::Result<String> {
    let path = Path::new(root).join("cbb-dynasty.sqlite");
    let db = path.to_str().ok_or("Invalid save path")?;
    match domain {
        "storage" => crate::backup::run(input, root, db),
        "careers" => crate::careers::run(input, db),
        "development" => crate::development::run(input, db),
        "dynasty" => crate::dynasty::run(input, db),
        "economy" => crate::economy::run(input, db),
        "editor" => crate::editor_packs::run(input, db),
        "live" => crate::live_game::run(input, db),
        "programs" => crate::programs::run(input, db),
        "recruiting" => crate::recruiting::run(input, db),
        "statistics" => crate::statistics::run(input, db),
        "import" => {
            sim_storage::verify_database_path(
                &path,
                sim_world::SAVE_SCHEMA_SUPPORT,
                &sim_world::SaveBackupVerifier,
            )
            .map_err(|e| e.to_string())?;
            crate::dynasty::run(input, db)
        }
        "export" => {
            let connection = rusqlite::Connection::open_with_flags(
                path,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
            )
            .map_err(|e| e.to_string())?;
            let active: bool = connection
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM live_game_session_checkpoint)",
                    [],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if active {
                return Ok(r#"{"ok":false,"code":"active-game"}"#.to_owned());
            }
            connection
                .backup(
                    rusqlite::MAIN_DB,
                    Path::new(root).join("transfer.sqlite"),
                    None::<fn(rusqlite::backup::Progress)>,
                )
                .map_err(|e| e.to_string())?;
            Ok(r#"{"ok":true,"result":true}"#.to_owned())
        }
        _ => Err("Unknown Android command".into()),
    }
}

// SAFETY: this symbol and its argument order match the static Java native method.
#[unsafe(no_mangle)]
pub extern "system" fn Java_game_cbb_dynasty_MainActivity_execute(
    mut env: JNIEnv,
    _class: JClass,
    domain: JString,
    input: JString,
    root: JString,
) -> jstring {
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let mut read = |s: &JString| {
            env.get_string(s)
                .map(String::from)
                .map_err(|e| e.to_string())
        };
        dispatch(&read(&domain)?, &read(&input)?, &read(&root)?)
    }))
    .unwrap_or_else(|_| Err("Simulation interrupted".into()));
    let json = result.unwrap_or_else(|message| {
        serde_json::json!({"ok":false,"error":{"message":message}}).to_string()
    });
    env.new_string(json)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}
