use serde_json::json;
use vercel_runtime::{run, Body, Error, Request, Response, StatusCode};
use register_lib::{
    db,
    error::ApiError,
    models::{IngestPayload, TelemetryEvent},
    security,
};

#[tokio::main]
async fn main() -> Result<(), Error> {
    run(handler).await
}

pub async fn handler(req: Request) -> Result<Response<Body>, Error> {
    let origin = security::allowed_origin(&req);

    if !security::is_allowed_origin(&req) {
        return Ok(ApiError::Forbidden("Origin not allowed".to_string()).into_response_with_origin(None));
    }

    // 1. CORS Preflight
    if req.method() == "OPTIONS" {
        let mut builder = Response::builder()
            .status(StatusCode::OK)
            .header("Access-Control-Allow-Methods", "POST, OPTIONS")
            .header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            .header("Access-Control-Max-Age", "600");
        if let Some(origin) = origin.as_deref() {
            builder = builder.header("Access-Control-Allow-Origin", origin).header("Vary", "Origin");
        }
        return Ok(builder.body(Body::Empty).unwrap_or_else(|_| Response::new(Body::Empty)));
    }

    if req.method() != "POST" {
        return Ok(ApiError::MethodNotAllowed.into_response_with_origin(origin.as_deref()));
    }

    if !security::allow_telemetry_request(&req) {
        return Ok(ApiError::TooManyRequests("Too many telemetry requests".to_string()).into_response_with_origin(origin.as_deref()));
    }

    // 2. Parse body
    let body_bytes = req.body();
    if body_bytes.is_empty() {
        return Ok(ApiError::BadRequest("Request body cannot be empty".to_string()).into_response_with_origin(origin.as_deref()));
    }
    if body_bytes.len() > security::MAX_BODY_BYTES {
        return Ok(ApiError::PayloadTooLarge("Telemetry payload is too large".to_string()).into_response_with_origin(origin.as_deref()));
    }

    let payload: IngestPayload = match serde_json::from_slice(body_bytes) {
        Ok(p) => p,
        Err(e) => {
            return Ok(ApiError::BadRequest(format!("Failed to parse JSON telemetry event: {}", e)).into_response_with_origin(origin.as_deref()));
        }
    };

    let events = payload.into_events();
    if events.is_empty() || events.len() > security::MAX_EVENTS {
        return Ok(ApiError::BadRequest(format!("Telemetry must contain between 1 and {} events", security::MAX_EVENTS)).into_response_with_origin(origin.as_deref()));
    }
    if events.iter().any(|event| !valid_event(event)) {
        return Ok(ApiError::BadRequest("Telemetry event contains invalid fields".to_string()).into_response_with_origin(origin.as_deref()));
    }

    // 3. Insert into Turso or log in degraded mode
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(4))
        .build()
        .unwrap_or_default();

    let storage_mode = match db::insert_events(&client, &events).await {
        Ok(mode) => mode,
        Err(err) => {
            println!("[TELEMETRY_INSERT_WARN] {}", err);
            "degraded_fallback".to_string()
        }
    };

    let res_body = json!({
        "ok": true,
        "accepted": events.len(),
        "storage": storage_mode
    });

    let body_str = serde_json::to_string(&res_body).unwrap_or_else(|_| "{\"ok\":true}".to_string());

    let mut builder = Response::builder()
        .status(StatusCode::ACCEPTED)
        .header("Content-Type", "application/json; charset=utf-8")
        .header("Cache-Control", "no-store")
        .header("Access-Control-Allow-Methods", "POST, OPTIONS")
        .header("Access-Control-Allow-Headers", "Content-Type, Authorization");
    if let Some(origin) = origin.as_deref() {
        builder = builder.header("Access-Control-Allow-Origin", origin).header("Vary", "Origin");
    }

    let response = builder
        .body(Body::from(body_str))
        .unwrap_or_else(|_| Response::new(Body::from("{\"ok\":true}")));

    Ok(response)
}

fn valid_event(event: &TelemetryEvent) -> bool {
    let valid_required = [&event.device_id, &event.session_id, &event.event_type]
        .iter()
        .all(|value| !value.trim().is_empty() && value.len() <= security::MAX_FIELD_LENGTH);
    if !valid_required {
        return false;
    }

    let optional_fields = [
        event.id.as_deref(),
        event.station_id.as_deref(),
        event.station_brand.as_deref(),
        event.fuel_type.as_deref(),
        event.province.as_deref(),
    ];
    if optional_fields.iter().flatten().any(|value| value.len() > security::MAX_FIELD_LENGTH) {
        return false;
    }

    if event.lat.is_some_and(|value| !value.is_finite() || !(-90.0..=90.0).contains(&value)) {
        return false;
    }
    if event.lng.is_some_and(|value| !value.is_finite() || !(-180.0..=180.0).contains(&value)) {
        return false;
    }

    event
        .metadata
        .as_ref()
        .and_then(|metadata| serde_json::to_vec(metadata).ok())
        .map(|metadata| metadata.len() <= security::MAX_METADATA_BYTES)
        .unwrap_or(event.metadata.is_none())
}
