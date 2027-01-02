use std::sync::Arc;

use bridge_host::BridgeHost;
use tauri::{
  menu::{Menu, MenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Manager, RunEvent,
};

mod bridge_host;

fn restore_main_window(app: &AppHandle) {
  let Some(window) = app.get_webview_window("main") else {
    eprintln!("[launcher] main window not found when restoring from tray");
    return;
  };
  if let Err(err) = window.show() {
    eprintln!("[launcher] failed to show main window from tray: {err}");
  }
  if let Err(err) = window.set_focus() {
    eprintln!("[launcher] failed to focus main window from tray: {err}");
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let host = Arc::new(BridgeHost::default());

  tauri::Builder::default()
    .setup(|app| {
      let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&open, &quit])?;
      let icon = app.default_window_icon().cloned().ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::NotFound, "default window icon is missing")
      })?;

      TrayIconBuilder::new()
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
          "open" => restore_main_window(app),
          "quit" => app.exit(0),
          _ => {}
        })
        .on_tray_icon_event(|tray, event| {
          if matches!(
            event,
            TrayIconEvent::Click {
              button: MouseButton::Left,
              button_state: MouseButtonState::Up,
              ..
            }
          ) {
            restore_main_window(tray.app_handle());
          }
        })
        .build(app)?;
      Ok(())
    })
    .plugin(tauri_plugin_store::Builder::default().build())
    .manage(host)
    .invoke_handler(tauri::generate_handler![
      bridge_host::bridge_ensure,
      bridge_host::bridge_start,
      bridge_host::bridge_stop,
      bridge_host::bridge_update_preferences,
      bridge_host::bridge_set_hardware_assignment,
      bridge_host::bridge_test_device,
      bridge_host::bridge_get_state,
      bridge_host::bridge_get_telemetry,
      bridge_host::bridge_shutdown,
    ])
    .build(tauri::generate_context!())
    .expect("error while building WinWing vibration launcher")
    .run(|app_handle, event| {
      match event {
        RunEvent::ExitRequested { .. } | RunEvent::Exit => {
          let state = app_handle.state::<Arc<BridgeHost>>();
          bridge_host::shutdown_host(state.as_ref());
        }
        _ => {}
      }
    });
}
