const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRIVATE_MEDIA_API = "https://dcds-public-media.dechampions03.workers.dev";

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allowed = new Set([
    "https://dechampions03-leader.github.io",
    "https://dechampionsdigital.com",
    "https://www.dechampionsdigital.com"
  ]).has(origin);
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "https://dechampions03-leader.github.io",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function reply(request, payload, status) {
  return new Response(JSON.stringify(payload), {
    status: status || 200,
    headers: { ...JSON_HEADERS, ...corsHeaders(request) }
  });
}
function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}
function getBearer(request) {
  const value = request.headers.get("Authorization") || "";
  if (!value.startsWith("Bearer ")) throw fail(401, "Please sign in again.");
  return value.slice(7).trim();
}
async function readJson(request) {
  try { return await request.json(); }
  catch (_) { throw fail(400, "A valid JSON request is required."); }
}
function requireUuid(value, label) {
  if (typeof value !== "string" || !UUID_RE.test(value)) throw fail(400, "A valid " + label + " is required.");
  return value;
}
async function sbRequest(env, jwt, path, method, body, prefer) {
  const headers = {
    apikey: env.SUPABASE_ANON_KEY,
    Authorization: "Bearer " + jwt,
    Accept: "application/json"
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(env.SUPABASE_URL + "/rest/v1/" + path, {
    method: method || "GET",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store"
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (_) { data = text; }
  }
  if (!response.ok) {
    const message = typeof data === "object" && data && (data.message || data.error_description)
      ? data.message || data.error_description
      : "Community access could not be verified.";
    throw fail(response.status === 401 ? 401 : response.status === 403 ? 403 : 400, message);
  }
  return data;
}
async function authenticate(request, env) {
  const jwt = getBearer(request);
  const response = await fetch(env.SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: "Bearer " + jwt },
    cache: "no-store"
  });
  if (!response.ok) throw fail(401, "Your sign-in session is invalid or expired.");
  const user = await response.json();
  const isAdmin = await sbRequest(env, jwt, "rpc/is_dcds_admin", "POST", {});
  return { jwt, user, isAdmin: isAdmin === true };
}
function assertProviderConfigured(env) {
  if (!env.REALTIMEKIT_API_TOKEN_SECRET) throw fail(503, "The DCDS Production call service needs its private RealtimeKit API token secret configured.");
}
async function rtkRequest(env, path, method, body) {
  assertProviderConfigured(env);
  const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" +
    env.CLOUDFLARE_ACCOUNT_ID + "/realtime/kit/" + env.REALTIMEKIT_APP_ID + path, {
    method: method || "GET",
    headers: {
      Authorization: "Bearer " + env.REALTIMEKIT_API_TOKEN_SECRET,
      "Content-Type": "application/json"
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store"
  });
  let payload = {};
  try { payload = await response.json(); } catch (_) {}
  if (!response.ok || payload.success === false) {
    const providerError = payload.error && typeof payload.error === "object" ? payload.error : {};
    const message = providerError.message || (typeof payload.error === "string" ? payload.error : "") ||
      "RealtimeKit could not complete this call action.";
    const error = fail(response.status >= 400 && response.status < 500 ? response.status : 502, message);
    error.providerPath = path;
    error.providerStatus = response.status;
    error.providerDetails = Array.isArray(providerError.errors)
      ? providerError.errors.slice(0, 4).map(item => ({
          field: item && (item.field || item.path || item.parameter) || null,
          message: item && item.message || null
        }))
      : [];
    throw error;
  }
  return payload.data || {};
}
async function getRoom(env, jwt, roomId) {
  const rows = await sbRequest(env, jwt,
    "dcds_community_rooms?id=eq." + encodeURIComponent(roomId) +
    "&is_active=eq.true&select=id,cohort,title,room_type,is_active",
    "GET");
  if (!Array.isArray(rows) || !rows.length) throw fail(403, "This group is unavailable or you are not approved to access it.");
  return rows[0];
}
async function requireActiveRoomMembership(env, jwt, userId, roomId) {
  const rows = await sbRequest(env, jwt,
    "dcds_community_memberships?room_id=eq." + encodeURIComponent(roomId) +
    "&user_id=eq." + encodeURIComponent(userId) +
    "&status=eq.active&select=room_id",
    "GET");
  if (!Array.isArray(rows) || !rows.length) {
    throw fail(403, "You must be an active member of this exact group to join its call.");
  }
}
async function getActiveCall(env, jwt, roomId) {
  const rows = await sbRequest(env, jwt,
    "dcds_community_calls?room_id=eq." + encodeURIComponent(roomId) +
    "&status=eq.active&select=id,room_id,cohort,call_type,provider_meeting_id,speaking_mode,created_by,started_at&order=started_at.desc&limit=1",
    "GET");
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}
function presetFor(env, callType, isAdmin, approved) {
  const preset = isAdmin
    ? (callType === "audio" ? env.DCDS_AUDIO_ADMIN_PRESET : env.DCDS_VIDEO_ADMIN_PRESET)
    : approved
      ? (callType === "audio" ? env.DCDS_AUDIO_SPEAKER_PRESET : env.DCDS_VIDEO_SPEAKER_PRESET)
      : (callType === "audio" ? env.DCDS_AUDIO_MEMBER_PRESET : env.DCDS_VIDEO_MEMBER_PRESET);
  if (!preset) throw fail(503, "The DCDS call roles are not fully configured yet.");
  return preset;
}
async function getAdminUserIds(env, jwt, callCreatorId) {
  const ids = new Set(callCreatorId ? [callCreatorId] : []);
  try {
    const rows = await sbRequest(env, jwt, "dcds_admins?select=user_id", "GET");
    for (const row of rows || []) if (row.user_id) ids.add(row.user_id);
  } catch (error) {
    console.error(JSON.stringify({ event: "community_call_admin_list_unavailable", error: String(error) }));
  }
  return ids;
}
async function registerParticipant(env, auth, callId, providerParticipant, presetName) {
  return await sbRequest(env, auth.jwt, "rpc/dcds_community_register_call_participant", "POST", {
    p_call_id: callId,
    p_provider_participant_id: providerParticipant.id,
    p_preset_name: presetName
  });
}
async function loadCallParticipantProfile(env, auth) {
  const fallbackName = String(
    auth.user.user_metadata &&
      (auth.user.user_metadata.full_name || auth.user.user_metadata.name || auth.user.user_metadata.display_name) ||
    "DCDS Community member"
  ).trim().slice(0, 80);
  let profile = null;
  try {
    const rows = await sbRequest(
      env,
      auth.jwt,
      "dcds_community_profiles?user_id=eq." + encodeURIComponent(auth.user.id) +
        "&select=display_name,avatar_path&limit=1",
      "GET"
    );
    profile = Array.isArray(rows) && rows.length ? rows[0] : null;
  } catch (error) {
    console.warn(JSON.stringify({
      event: "community_call_profile_lookup_unavailable",
      user_id: auth.user.id,
      error: String(error && error.message || error)
    }));
  }

  let picture = null;
  // Production R2 currently exposes private/media but not the avatar URL signer. Do not call Development for optional profile photos.
  const avatarPath = "";
  if (avatarPath) {
    try {
      // The private-media Worker validates this member's own profile reference,
      // then returns a short-lived HMAC URL that RealtimeKit can fetch without a DCDS JWT.
      const response = await fetch(PRIVATE_MEDIA_API + "/private/avatar-url", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + auth.jwt,
          "X-Object-Key": avatarPath
        },
        cache: "no-store"
      });
      let result = {};
      try { result = await response.json(); } catch (_) {}
      const candidate = typeof result.url === "string" ? result.url : "";
      if (response.ok && result.success === true && candidate.startsWith("https://")) {
        // Confirm that RealtimeKit can fetch the temporary URL as an image before
        // including it in the participant-creation payload.
        const urlCheck = await fetch(candidate, { method: "HEAD", cache: "no-store" });
        const contentType = (urlCheck.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        if (urlCheck.ok && ["image/jpeg", "image/png", "image/webp"].includes(contentType)) {
          picture = candidate;
        } else {
          console.warn(JSON.stringify({
            event: "community_call_avatar_url_not_fetchable",
            user_id: auth.user.id,
            status: urlCheck.status,
            content_type: contentType || null
          }));
        }
      } else {
        console.warn(JSON.stringify({
          event: "community_call_avatar_unavailable",
          user_id: auth.user.id,
          status: response.status,
          error: result.error || "Private media did not issue a temporary avatar URL."
        }));
      }
    } catch (error) {
      console.warn(JSON.stringify({
        event: "community_call_avatar_unavailable",
        user_id: auth.user.id,
        error: String(error && error.message || error)
      }));
    }
  }

  return {
    displayName: String(profile && profile.display_name || fallbackName).trim().slice(0, 80) || fallbackName,
    picture
  };
}
async function issueParticipant(env, meetingId, auth, presetName, previousId) {
  const expiresOn = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const base = "/meetings/" + meetingId + "/participants";
  const profile = await loadCallParticipantProfile(env, auth);
  const participantDetails = { name: profile.displayName };
  if (profile.picture) participantDetails.picture = profile.picture;

  const retryWithoutPicture = async (operation) => {
    try {
      return await operation({ ...participantDetails });
    } catch (error) {
      const isValidationFailure = error && (
        error.providerStatus === 400 ||
        error.providerStatus === 422 ||
        /request validation failed/i.test(String(error.message || ""))
      );
      if (!profile.picture || !isValidationFailure) throw error;

      console.warn(JSON.stringify({
        event: "community_call_avatar_payload_rejected_retrying_without_picture",
        user_id: auth.user.id,
        provider_path: error.providerPath || base,
        provider_status: error.providerStatus || null,
        provider_details: error.providerDetails || []
      }));
      // Photo metadata must never block an otherwise-authorised audio/video call.
      return await operation({ name: profile.displayName });
    }
  };

  if (previousId) {
    await retryWithoutPicture(details => rtkRequest(env, base + "/" + previousId, "PATCH", {
      ...details,
      preset_name: presetName
    }));
    const refreshed = await rtkRequest(env, base + "/" + previousId + "/token", "POST", { expires_on: expiresOn });
    if (!refreshed.token) throw fail(502, "RealtimeKit did not issue a participant token.");
    return { id: previousId, token: refreshed.token, picture: profile.picture };
  }

  const created = await retryWithoutPicture(details => rtkRequest(env, base, "POST", {
    ...details,
    custom_participant_id: auth.user.id,
    preset_name: presetName,
    token: { expires_on: expiresOn }
  }));
  if (!created.id || !created.token) throw fail(502, "RealtimeKit did not issue a participant token.");
  return { id: created.id, token: created.token, picture: profile.picture };
}
async function startCall(request, env, auth, body) {
  if (!auth.isAdmin) throw fail(403, "Only an authorised DCDS administrator can start a group call.");
  const roomId = requireUuid(body.room_id, "group");
  const callType = body.call_type === "audio" ? "audio" : body.call_type === "video" ? "video" : "";
  if (!callType) throw fail(400, "Choose an audio or video call.");
  // Record the moment the administrator initiates Start, before provider setup work.
  const startedAt = new Date().toISOString();
  const room = await getRoom(env, auth.jwt, roomId);
  const current = await getActiveCall(env, auth.jwt, roomId);
  if (current) throw fail(409, "A call is already active in this group.");
  const providerMeeting = await rtkRequest(env, "/meetings", "POST", {
    title: "DCDS " + callType + " call - " + room.title,
    persist_chat: false,
    record_on_start: false,
    live_stream_on_start: false,
    session_keep_alive_time_in_secs: 90
  });
  if (!providerMeeting.id) throw fail(502, "RealtimeKit did not create the meeting.");
  let call = null;
  try {
    const rows = await sbRequest(env, auth.jwt, "dcds_community_calls?select=id,room_id,cohort,call_type,provider_meeting_id,speaking_mode,status,started_at", "POST", {
      room_id: room.id,
      cohort: room.cohort,
      call_type: callType,
      provider_meeting_id: providerMeeting.id,
      status: "active",
      speaking_mode: "approval",
      started_at: startedAt,
      created_by: auth.user.id
    }, "return=representation");
    call = Array.isArray(rows) ? rows[0] : null;
    if (!call) throw fail(502, "The call session could not be saved.");
    const preset = presetFor(env, callType, true, true);
    const participant = await issueParticipant(env, providerMeeting.id, auth, preset, null);
    await registerParticipant(env, auth, call.id, participant, preset);
    return reply(request, {
      call: call,
      meeting_id: providerMeeting.id,
      participant_id: participant.id,
      auth_token: participant.token,
      is_admin: true,
      call_type: callType,
      speaking_mode: "approval"
    }, 201);
  } catch (error) {
    try { await rtkRequest(env, "/meetings/" + providerMeeting.id, "PATCH", { status: "INACTIVE" }); } catch (_) {}
    if (call && call.id) {
      try { await sbRequest(env, auth.jwt, "dcds_community_calls?id=eq." + call.id, "PATCH", { status: "ended", ended_at: new Date().toISOString() }, "return=minimal"); } catch (_) {}
    }
    throw error;
  }
}
async function joinCall(request, env, auth, body) {
  const roomId = requireUuid(body.room_id, "group");
  const room = await getRoom(env, auth.jwt, roomId);
  if (!auth.isAdmin) await requireActiveRoomMembership(env, auth.jwt, auth.user.id, room.id);
  let call = null;
  if (body.call_id) {
    const callId = requireUuid(body.call_id, "call");
    const rows = await sbRequest(env, auth.jwt,
      "dcds_community_calls?id=eq." + callId + "&room_id=eq." + roomId + "&status=eq.active&select=id,room_id,cohort,call_type,provider_meeting_id,speaking_mode,created_by,started_at",
      "GET");
    call = Array.isArray(rows) && rows.length ? rows[0] : null;
  } else {
    call = await getActiveCall(env, auth.jwt, roomId);
  }
  if (!call || call.cohort !== room.cohort) throw fail(404, "There is no active call in this group.");
  const existingRows = await sbRequest(env, auth.jwt,
    "dcds_community_call_participants?call_id=eq." + call.id +
    "&user_id=eq." + encodeURIComponent(auth.user.id) +
    "&select=provider_participant_id,speaker_approved,preset_name",
    "GET");
  const existing = Array.isArray(existingRows) && existingRows.length ? existingRows[0] : null;
  const approved = auth.isAdmin || call.speaking_mode === "all" || !!(existing && existing.speaker_approved);
  const preset = presetFor(env, call.call_type, auth.isAdmin, approved);
  const participant = await issueParticipant(
    env, call.provider_meeting_id, auth, preset,
    existing ? existing.provider_participant_id : null
  );
  await registerParticipant(env, auth, call.id, participant, preset);
  return reply(request, {
    call: call,
    meeting_id: call.provider_meeting_id,
    participant_id: participant.id,
    auth_token: participant.token,
    is_admin: auth.isAdmin,
    call_type: call.call_type,
    speaker_approved: approved,
    speaking_mode: call.speaking_mode
  });
}
async function requestSpeaking(request, env, auth, body) {
  if (auth.isAdmin) throw fail(403, "Administrators do not need to request speaking permission.");
  const callId = requireUuid(body.call_id, "call");
  const result = await sbRequest(env, auth.jwt, "rpc/dcds_community_request_call_speaking", "POST", {
    p_call_id: callId
  });
  return reply(request, { success: true, requested_at: result && result.speaker_requested_at ? result.speaker_requested_at : new Date().toISOString() });
}
async function setSpeakingMode(request, env, auth, body) {
  if (!auth.isAdmin) throw fail(403, "Only an authorised DCDS administrator can change speaking permissions.");
  const callId = requireUuid(body.call_id, "call");
  const mode = body.mode === "all" ? "all" : body.mode === "approval" ? "approval" : "";
  if (!mode) throw fail(400, "Choose all speakers or admin approval.");
  const calls = await sbRequest(env, auth.jwt,
    "dcds_community_calls?id=eq." + callId + "&status=eq.active&select=id,call_type,provider_meeting_id,created_by",
    "GET");
  const call = Array.isArray(calls) && calls.length ? calls[0] : null;
  if (!call) throw fail(404, "This call has ended.");
  const participantRows = await sbRequest(env, auth.jwt,
    "dcds_community_call_participants?call_id=eq." + callId + "&select=user_id,provider_participant_id",
    "GET");
  const adminIds = await getAdminUserIds(env, auth.jwt, call.created_by);
  const memberRows = (participantRows || []).filter(row => !adminIds.has(row.user_id));
  const notAdminFilter = "not.in.(" + Array.from(adminIds).join(",") + ")";
  const approved = mode === "all";
  const memberPreset = presetFor(env, call.call_type, false, approved);
  let mutedParticipants = 0;

  // For approval-only mode, mute current members before removing their mic
  // permission. For all-speakers mode, permission is granted but never unmuted.
  if (mode === "approval" && memberRows.length) {
    const muteResult = await rtkRequest(env, "/meetings/" + call.provider_meeting_id + "/active-session/mute", "POST", {
      participant_ids: memberRows.map(row => row.provider_participant_id)
    });
    mutedParticipants = muteResult.muted_participants_count || memberRows.length;
  }
  for (const row of memberRows) {
    await rtkRequest(env, "/meetings/" + call.provider_meeting_id + "/participants/" + row.provider_participant_id, "PATCH", { preset_name: memberPreset });
  }

  // Persist the new policy only after RealtimeKit accepted all live participant changes.
  await sbRequest(env, auth.jwt, "dcds_community_calls?id=eq." + callId, "PATCH", { speaking_mode: mode }, "return=minimal");
  if (adminIds.size) await sbRequest(env, auth.jwt,
    "dcds_community_call_participants?call_id=eq." + callId + "&user_id=" + encodeURIComponent(notAdminFilter),
    "PATCH",
    { speaker_approved: approved, speaker_requested_at: null, preset_name: memberPreset },
    "return=minimal");

  return reply(request, { success: true, speaking_mode: mode, participant_count: memberRows.length, muted_participants_count: mutedParticipants });
}
async function setSelectedApprovals(request, env, auth, body) {
  if (!auth.isAdmin) throw fail(403, "Only an authorised DCDS administrator can approve speakers.");
  const callId = requireUuid(body.call_id, "call");
  if (!Array.isArray(body.user_ids) || body.user_ids.length < 1 || body.user_ids.length > 100) throw fail(400, "Select at least one participant.");
  const userIds = [...new Set(body.user_ids.map(id => requireUuid(id, "participant")))];
  if (typeof body.approved !== "boolean") throw fail(400, "Choose whether to approve or revoke speaking permission.");
  const calls = await sbRequest(env, auth.jwt,
    "dcds_community_calls?id=eq." + callId + "&status=eq.active&select=id,call_type,provider_meeting_id,created_by",
    "GET");
  const call = Array.isArray(calls) && calls.length ? calls[0] : null;
  if (!call) throw fail(404, "This call has ended.");
  const adminIds = await getAdminUserIds(env, auth.jwt, call.created_by);
  if (userIds.some(id => adminIds.has(id))) throw fail(400, "DCDS administrators already have administrator controls.");
  const idsFilter = "in.(" + userIds.join(",") + ")";
  const rows = await sbRequest(env, auth.jwt,
    "dcds_community_call_participants?call_id=eq." + callId + "&user_id=" + encodeURIComponent(idsFilter) + "&select=user_id,provider_participant_id",
    "GET");
  if (!Array.isArray(rows) || rows.length !== userIds.length) throw fail(400, "One or more selected participants are not in this call.");
  const preset = presetFor(env, call.call_type, false, body.approved);
  if (!body.approved) {
    await rtkRequest(env, "/meetings/" + call.provider_meeting_id + "/active-session/mute", "POST", {
      participant_ids: rows.map(row => row.provider_participant_id)
    });
  }
  for (const row of rows) {
    await rtkRequest(env, "/meetings/" + call.provider_meeting_id + "/participants/" + row.provider_participant_id, "PATCH", { preset_name: preset });
  }
  await sbRequest(env, auth.jwt,
    "dcds_community_call_participants?call_id=eq." + callId + "&user_id=" + encodeURIComponent(idsFilter),
    "PATCH",
    { speaker_approved: body.approved, speaker_requested_at: null, preset_name: preset },
    "return=minimal");
  return reply(request, { success: true, approved: body.approved, user_ids: userIds });
}
async function muteAll(request, env, auth, body) {
  if (!auth.isAdmin) throw fail(403, "Only an authorised DCDS administrator can mute a group call.");
  const callId = requireUuid(body.call_id, "call");
  const calls = await sbRequest(env, auth.jwt,
    "dcds_community_calls?id=eq." + callId + "&status=eq.active&select=provider_meeting_id,created_by",
    "GET");
  const call = Array.isArray(calls) && calls.length ? calls[0] : null;
  if (!call) throw fail(404, "This call has ended.");
  const participantRows = await sbRequest(env, auth.jwt,
    "dcds_community_call_participants?call_id=eq." + callId + "&select=user_id,provider_participant_id",
    "GET");
  const adminIds = await getAdminUserIds(env, auth.jwt, call.created_by);
  const memberRows = (participantRows || []).filter(row => !adminIds.has(row.user_id));
  if (!memberRows.length) return reply(request, { success: true, muted_participants_count: 0 });
  const result = await rtkRequest(env, "/meetings/" + call.provider_meeting_id + "/active-session/mute", "POST", {
    participant_ids: memberRows.map(row => row.provider_participant_id)
  });
  return reply(request, { success: true, muted_participants_count: result.muted_participants_count || memberRows.length });
}
async function endCall(request, env, auth, body) {
  if (!auth.isAdmin) throw fail(403, "Only an authorised DCDS administrator can end a group call.");
  const callId = requireUuid(body.call_id, "call");
  // Capture the end boundary immediately on request receipt, before database/provider latency.
  const endedAt = new Date().toISOString();
  const calls = await sbRequest(env, auth.jwt,
    "dcds_community_calls?id=eq." + callId + "&status=eq.active&select=id,room_id,call_type,started_at,provider_meeting_id",
    "GET");
  const call = Array.isArray(calls) && calls.length ? calls[0] : null;
  if (!call) throw fail(404, "This call has already ended.");

  await rtkRequest(env, "/meetings/" + call.provider_meeting_id, "PATCH", { status: "INACTIVE" });
  await sbRequest(env, auth.jwt, "dcds_community_calls?id=eq." + callId, "PATCH", {
    status: "ended",
    ended_at: endedAt
  }, "return=minimal");

  // Calculate the final duration from this call row only. A later call gets a new row
  // and a new started_at, so no previous session duration can carry over.
  const startedMs = Date.parse(call.started_at || "");
  const endedMs = Date.parse(endedAt);
  const durationSeconds = Number.isFinite(startedMs) && Number.isFinite(endedMs)
    ? Math.max(0, Math.floor((endedMs - startedMs) / 1000))
    : null;
  const formatClock = seconds => {
    const safe = Math.max(0, Number(seconds) || 0);
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor(safe / 60) % 60;
    const remaining = safe % 60;
    return [hours, minutes, remaining].map(value => String(value).padStart(2, "0")).join(":");
  };
  const formatWords = seconds => {
    if (seconds === null) return "duration unavailable";
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const remaining = seconds % 60;
    const parts = [];
    if (hours) parts.push(hours + " hour" + (hours === 1 ? "" : "s"));
    if (minutes) parts.push(minutes + " minute" + (minutes === 1 ? "" : "s"));
    if (remaining || !parts.length) parts.push(remaining + " second" + (remaining === 1 ? "" : "s"));
    return parts.join(", ");
  };
  const durationClock = durationSeconds === null ? "Unavailable" : formatClock(durationSeconds);
  const durationWords = formatWords(durationSeconds);
  const callLabel = call.call_type === "video" ? "Video call" : "Audio call";
  const summaryBody = "📞 Group call ended · " + callLabel + " · Duration: " +
    (durationSeconds === null ? durationWords : durationClock + " (" + durationWords + ")") + ".";

  // This authenticated admin insert uses the same room permissions as a normal
  // administrator message. The message guard publishes it to the whole group.
  let summaryPosted = false;
  try {
    await sbRequest(env, auth.jwt, "dcds_community_messages", "POST", {
      room_id: call.room_id,
      author_id: auth.user.id,
      body: summaryBody
    }, "return=minimal");
    summaryPosted = true;
  } catch (summaryError) {
    console.error(JSON.stringify({
      event: "community_call_summary_message_failed",
      call_id: callId,
      room_id: call.room_id,
      error: summaryError instanceof Error ? summaryError.message : String(summaryError)
    }));
  }

  return reply(request, {
    success: true,
    ended: true,
    duration_seconds: durationSeconds,
    duration_clock: durationClock,
    duration_text: durationWords,
    summary_posted: summaryPosted
  });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
    if (url.pathname === "/health" && request.method === "GET") {
      let realtimeKitApi = "missing_secret";
      let providerReady = false;
      if (env.REALTIMEKIT_API_TOKEN_SECRET && env.CLOUDFLARE_ACCOUNT_ID && env.REALTIMEKIT_APP_ID) {
        try {
          // Read one page only: this verifies credentials and app access without creating a meeting.
          await rtkRequest(env, "/meetings?page_no=1&per_page=1", "GET");
          realtimeKitApi = "authenticated";
          providerReady = true;
        } catch (error) {
          const status = error && error.status ? error.status : 502;
          realtimeKitApi = status === 401 || status === 403
            ? "authentication_failed"
            : status === 404
              ? "app_or_endpoint_not_found"
              : "provider_unavailable";
        }
      } else if (env.REALTIMEKIT_API_TOKEN_SECRET) {
        realtimeKitApi = "missing_configuration";
      }
      return reply(request, {
        service: "DCDS Community Calls",
        ready: providerReady,
        realtimekit_api: realtimeKitApi,
        environment: "production"
      }, providerReady ? 200 : 503);
    }
    if (url.pathname === "/" && request.method === "GET") return reply(request, { service: "DCDS Community Calls", status: "online" });
    try {
      if (request.method !== "POST") throw fail(405, "Method not allowed.");
      const auth = await authenticate(request, env);
      const body = await readJson(request);
      if (url.pathname === "/calls/start") return await startCall(request, env, auth, body);
      if (url.pathname === "/calls/join") return await joinCall(request, env, auth, body);
      if (url.pathname === "/calls/request-speaking") return await requestSpeaking(request, env, auth, body);
      if (url.pathname === "/calls/speaking-mode") return await setSpeakingMode(request, env, auth, body);
      if (url.pathname === "/calls/approvals") return await setSelectedApprovals(request, env, auth, body);
      if (url.pathname === "/calls/mute-all") return await muteAll(request, env, auth, body);
      if (url.pathname === "/calls/end") return await endCall(request, env, auth, body);
      throw fail(404, "Unknown community call action.");
    } catch (error) {
      const status = error && error.status ? error.status : 500;
      const message = status === 500 ? "The call service encountered an unexpected error. Please try again." : error.message;
      console.error(JSON.stringify({
        event: "community_call_request_failed",
        path: url.pathname,
        status,
        error: error instanceof Error ? error.message : String(error),
        provider_path: error && error.providerPath || null,
        provider_status: error && error.providerStatus || null,
        provider_details: error && error.providerDetails || []
      }));
      return reply(request, { error: message }, status);
    }
  }
};
