// Supabase Edge Function: Односторонняя синхронизация задач (App -> Google Calendar)
// Секреты (хранятся только в Supabase Edge Function Secrets):
//   GOOGLE_SERVICE_ACCOUNT_JSON  — JSON сервисного аккаунта Google с доступом к календарю
//   TASKS_CALENDAR_ID            — c3c3777eec7193e49cd74430e03b0ff41da0b9e607337ec35b238e39fe1a4c1a@group.calendar.google.com
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

interface TaskPayload {
  type: 'INSERT' | 'UPDATE' | 'DELETE';
  record: {
    id: string;
    title: string;
    status: string;
    priority: string;
    planned_date: string | null;
    start_time: string | null;
    end_time: string | null;
    google_event_id: string | null;
    is_deleted: boolean;
  };
}

async function getGoogleAccessToken(saJson: string): Promise<string> {
  const sa = JSON.parse(saJson);
  const now = Math.floor(Date.now() / 1000);
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = btoa(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/calendar.events',
      aud: 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  );
  const unsigned = `${header}.${claim}`;
  const pem = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\n/g, '');
  const binaryDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    binaryDer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const jwt = `${unsigned}.${sig}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Google OAuth error: ${JSON.stringify(data)}`);
  return data.access_token;
}

serve(async (req) => {
  try {
    const payload: TaskPayload = await req.json();
    const task = payload.record;
    const calendarId =
      Deno.env.get('TASKS_CALENDAR_ID') ||
      'c3c3777eec7193e49cd74430e03b0ff41da0b9e607337ec35b238e39fe1a4c1a@group.calendar.google.com';
    const saJson = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
    if (!saJson) {
      return new Response(JSON.stringify({ skipped: true, reason: 'GOOGLE_SERVICE_ACCOUNT_JSON not configured' }), {
        status: 200,
      });
    }

    const token = await getGoogleAccessToken(saJson);
    const baseUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

    // Удаление события, если задача удалена или очищены дата/время
    if (task.is_deleted || !task.planned_date || !task.start_time || !task.end_time) {
      if (task.google_event_id) {
        await fetch(`${baseUrl}/${encodeURIComponent(task.google_event_id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      return new Response(JSON.stringify({ ok: true, action: 'deleted_or_skipped' }), { status: 200 });
    }

    const eventBody = {
      summary: `[${task.priority}] ${task.title}`,
      description: `Статус: ${task.status}\nTask ID: ${task.id}`,
      start: { dateTime: `${task.planned_date}T${task.start_time}+03:00` },
      end: { dateTime: `${task.planned_date}T${task.end_time}+03:00` },
    };

    const url = task.google_event_id ? `${baseUrl}/${encodeURIComponent(task.google_event_id)}` : baseUrl;
    const method = task.google_event_id ? 'PUT' : 'POST';

    const gRes = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(eventBody),
    });
    const gData = await gRes.json();

    if (!task.google_event_id && gData.id) {
      const supabase = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
      );
      await supabase.from('task').update({ google_event_id: gData.id }).eq('id', task.id);
    }

    return new Response(JSON.stringify({ ok: true, google_event_id: gData.id }), { status: 200 });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
