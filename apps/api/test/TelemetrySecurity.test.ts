import { describe, expect, it } from 'bun:test';
import { handleRegisterEvent } from '../src/presentation/controllers/registerController';

const event = {
  device_id: 'device-test',
  session_id: 'session-test',
  event_type: 'station_detail_viewed',
  station_id: 'miteco_123',
  lat: 40.4168,
  lng: -3.7038,
  metadata: { platform: 'test' },
};

describe('telemetry security', () => {
  it('accepts a valid event from an allowed origin', async () => {
    const req = new Request('http://localhost:3002/api/register/event', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        'X-Forwarded-For': '198.51.100.10',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    });

    const response = await handleRegisterEvent(req);
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3000');
  });

  it('rejects events from an unapproved origin', async () => {
    const req = new Request('http://localhost:3002/api/register/event', {
      method: 'POST',
      headers: {
        Origin: 'https://attacker.example',
        'X-Forwarded-For': '198.51.100.11',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(event),
    });

    const response = await handleRegisterEvent(req);
    expect(response.status).toBe(403);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('rejects invalid coordinates before ingestion', async () => {
    const req = new Request('http://localhost:3002/api/register/event', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        'X-Forwarded-For': '198.51.100.12',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...event, lat: 999 }),
    });

    const response = await handleRegisterEvent(req);
    expect(response.status).toBe(400);
  });

  it('rejects payloads larger than the configured limit', async () => {
    const req = new Request('http://localhost:3002/api/register/event', {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3000',
        'X-Forwarded-For': '198.51.100.13',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...event, metadata: { value: 'x'.repeat(70_000) } }),
    });

    const response = await handleRegisterEvent(req);
    expect(response.status).toBe(413);
  });
});
