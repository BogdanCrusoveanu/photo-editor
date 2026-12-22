//! Settings from environment variables, listed in `architecture.md § Configuration`.

use std::env::{self, VarError};
use std::net::SocketAddr;
use std::num::NonZeroUsize;
use std::path::PathBuf;
use std::str::FromStr;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Config {
    pub bind: SocketAddr,
    pub data_dir: PathBuf,
    pub static_dir: PathBuf,
    pub cookie_secure: bool,
    pub trust_proxy: bool,
    pub registration_open: bool,
    pub user_quota_mb: u64,
    pub cutout_threads: NonZeroUsize,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
#[error("invalid value for {name}: {reason}")]
pub struct ConfigError {
    pub name: &'static str,
    pub reason: String,
}

impl Config {
    /// The storage one user may fill.
    pub fn user_quota_bytes(&self) -> u64 {
        self.user_quota_mb.saturating_mul(1024 * 1024)
    }

    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|name| match env::var(name) {
            Ok(value) => Ok(Some(value)),
            Err(VarError::NotPresent) => Ok(None),
            Err(VarError::NotUnicode(_)) => Err(ConfigError {
                name,
                reason: "not valid Unicode".into(),
            }),
        })
    }

    /// Reads the settings through `lookup`, so tests do not have to change the process environment.
    pub fn from_lookup(
        lookup: impl Fn(&'static str) -> Result<Option<String>, ConfigError>,
    ) -> Result<Self, ConfigError> {
        let read = |name: &'static str, default: &str| {
            let value = lookup(name)?.unwrap_or_else(|| default.to_owned());
            if value.is_empty() {
                return Err(ConfigError {
                    name,
                    reason: "must not be empty".into(),
                });
            }
            Ok((name, value))
        };

        Ok(Self {
            bind: parse(
                read("APP_BIND", "127.0.0.1:3000")?,
                "an address such as 127.0.0.1:3000",
            )?,
            data_dir: read("APP_DATA_DIR", "data")?.1.into(),
            static_dir: read("APP_STATIC_DIR", "frontend/build")?.1.into(),
            cookie_secure: parse(read("APP_COOKIE_SECURE", "true")?, "true or false")?,
            trust_proxy: parse(read("APP_TRUST_PROXY", "false")?, "true or false")?,
            registration_open: registration(read("APP_REGISTRATION", "open")?)?,
            user_quota_mb: parse(read("APP_USER_QUOTA_MB", "2048")?, "a whole number")?,
            cutout_threads: parse(
                read("APP_CUTOUT_THREADS", "4")?,
                "a whole number above zero",
            )?,
        })
    }
}

fn parse<T: FromStr>(
    (name, value): (&'static str, String),
    expected: &str,
) -> Result<T, ConfigError> {
    value.parse().map_err(|_| ConfigError {
        name,
        reason: format!("expected {expected}, got {value:?}"),
    })
}

fn registration((name, value): (&'static str, String)) -> Result<bool, ConfigError> {
    match value.as_str() {
        "open" => Ok(true),
        "closed" => Ok(false),
        _ => Err(ConfigError {
            name,
            reason: format!("expected open or closed, got {value:?}"),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(name: &'static str, value: &str) -> Result<Config, ConfigError> {
        Config::from_lookup(|asked| Ok((asked == name).then(|| value.to_owned())))
    }

    #[test]
    fn defaults() {
        let config = Config::from_lookup(|_| Ok(None)).unwrap();
        assert_eq!(config.bind, "127.0.0.1:3000".parse().unwrap());
        assert_eq!(config.data_dir, PathBuf::from("data"));
        assert_eq!(config.static_dir, PathBuf::from("frontend/build"));
        assert!(config.cookie_secure);
        assert!(!config.trust_proxy);
        assert!(config.registration_open);
        assert_eq!(config.user_quota_mb, 2048);
        assert_eq!(config.cutout_threads.get(), 4);
    }

    #[test]
    fn reads_values() {
        assert!(
            !with("APP_REGISTRATION", "closed")
                .unwrap()
                .registration_open
        );
        assert!(!with("APP_COOKIE_SECURE", "false").unwrap().cookie_secure);
    }

    #[test]
    fn invalid_values_name_the_variable() {
        for (name, value) in [
            ("APP_BIND", "nowhere"),
            ("APP_DATA_DIR", ""),
            ("APP_STATIC_DIR", ""),
            ("APP_COOKIE_SECURE", "yes"),
            ("APP_TRUST_PROXY", "1"),
            ("APP_REGISTRATION", "maybe"),
            ("APP_USER_QUOTA_MB", "-1"),
            ("APP_CUTOUT_THREADS", "0"),
        ] {
            let error = with(name, value).unwrap_err();
            assert!(error.to_string().contains(name), "{error}");
        }
    }
}
