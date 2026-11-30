use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use vercel_runtime::Request;

const DEFAULT_ALLOWED_ORIGINS: &[&str] = &[
    "https://lleno-porfa.vercel.app",
    "http://localhost:3000",
    "http://localhost",
    "capacitor://localhost",
];
const RATE_LIMIT_WINDOW: Duration = Duration::from_secs(60);
const RATE_LIMIT_MAX_REQUESTS: u32 = 60;

static REQUEST_WINDOWS: OnceLock<Mutex<HashMap<String, (Instant, u32)>>> = OnceLock::new();

fn allowed_origins() -> Vec<String> {
    if let Ok(configured) = std::env::var("CORS_ALLOWED_ORIGINS") {
        let origins: Vec<String> = configured
            .split(',')
            .map(str::trim)
            .filter(|origin| !origin.is_empty())
            .map(ToOwned::to_owned)
            .collect();
        if !origins.is_empty() {
            return origins;
        }
    }

    DEFAULT_ALLOWED_ORIGINS.iter().map(|origin| (*origin).to_string()).collect()
}

pub fn request_origin(req: &Request) -> Option<String> {
    req.headers()
        .get("origin")
        .and_then(|origin| origin.to_str().ok())
        .map(str::to_string)
}

pub fn is_allowed_origin(req: &Request) -> bool {
    request_origin(req)
        .map(|origin| allowed_origins().iter().any(|allowed| allowed == &origin))
        .unwrap_or(true)
}

pub fn allowed_origin(req: &Request) -> Option<String> {
    request_origin(req).filter(|origin| allowed_origins().iter().any(|allowed| allowed == origin))
}

pub fn allow_telemetry_request(req: &Request) -> bool {
    let client = req
        .headers()
        .get("x-forwarded-for")
        .or_else(|| req.headers().get("x-real-ip"))
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(',').next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("unknown")
        .to_string();

    let now = Instant::now();
    let windows = REQUEST_WINDOWS.get_or_init(|| Mutex::new(HashMap::new()));
    let Ok(mut windows) = windows.lock() else {
        return false;
    };

    let entry = windows.entry(client).or_insert((now, 0));
    if now.duration_since(entry.0) >= RATE_LIMIT_WINDOW {
        *entry = (now, 1);
        return true;
    }

    if entry.1 >= RATE_LIMIT_MAX_REQUESTS {
        return false;
    }

    entry.1 += 1;
    true
}

pub const MAX_BODY_BYTES: usize = 64 * 1024;
pub const MAX_EVENTS: usize = 50;
pub const MAX_FIELD_LENGTH: usize = 160;
pub const MAX_METADATA_BYTES: usize = 8 * 1024;
