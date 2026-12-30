use std::env;
use std::error::Error;
use std::net::SocketAddr;
use std::process::ExitCode;

use photo_editor::config::Config;
use photo_editor::error::ApiError;
use photo_editor::state::AppState;
use photo_editor::{auth, build_app, db};
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

/// ONNX Runtime reports hundreds of lines about each model it loads.
const DEFAULT_LOG: &str = "info,ort=warn";

#[tokio::main]
async fn main() -> ExitCode {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(DEFAULT_LOG));
    tracing_subscriber::fmt().with_env_filter(filter).init();

    let config = match Config::from_env() {
        Ok(config) => config,
        Err(error) => {
            tracing::error!("{error}");
            return ExitCode::FAILURE;
        }
    };

    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = match args[..] {
        [] | ["serve"] => serve(config).await,
        ["reset-password", email] => reset_password(config, email).await,
        _ => {
            eprintln!("usage: photo-editor [serve | reset-password <email>]");
            return ExitCode::from(2);
        }
    };
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!("failed: {error}");
            ExitCode::FAILURE
        }
    }
}

/// Works whether or not a server is using the same database.
async fn reset_password(config: Config, email: &str) -> Result<(), Box<dyn Error>> {
    // `connect` would create an empty database in a wrong folder, and find no account in it.
    let database = config.data_dir.join("app.db");
    if !database.is_file() {
        return Err(format!("no database at {}, check APP_DATA_DIR", database.display()).into());
    }

    let db = db::connect(&config.data_dir).await?;
    let password = auth::reset_password(&db, email).await;
    db.close().await;
    // The cause of an internal error is not in its message.
    let password = password.map_err(|error| match error {
        ApiError::Internal(cause) => cause.to_string(),
        other => other.to_string(),
    })?;
    let Some(password) = password else {
        return Err(format!("no account has the email {email}").into());
    };
    println!("New password: {password}");
    println!("It is shown only once. All sessions of this account have ended.");
    Ok(())
}

async fn serve(config: Config) -> Result<(), Box<dyn Error>> {
    let db = db::connect(&config.data_dir).await?;
    let listener = TcpListener::bind(config.bind).await?;
    tracing::info!("listening on http://{}", listener.local_addr()?);

    tokio::spawn(auth::delete_expired_sessions(db.clone()));

    let state = AppState::new(config, db.clone());
    if !state.cutout.available() {
        tracing::warn!("background removal is off: run `node scripts/fetch-model.mjs` to get it");
    }
    let app = build_app(state);
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    db.close().await;
    Ok(())
}

async fn shutdown() {
    if let Err(error) = tokio::signal::ctrl_c().await {
        tracing::error!("cannot listen for Ctrl+C: {error}");
        // Returning would stop the server, so wait forever instead.
        std::future::pending::<()>().await;
    }
    tracing::info!("stopping");
}
