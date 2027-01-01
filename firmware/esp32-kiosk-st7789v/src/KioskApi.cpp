#include "KioskApi.h"

#include "config.h"

namespace {

std::vector<KioskCandidate> parseCandidates(const JsonArray &rows) {
    std::vector<KioskCandidate> result;
    for (JsonObject row : rows) {
        KioskCandidate candidate;
        candidate.index = row["i"] | 0;
        candidate.nameMasked = row["name_masked"] | "";
        candidate.birthYear = row["birth_year"] | 0;
        candidate.bhytValid = row["bhyt_valid"] | false;
        JsonVariant appointment = row["appointment"];
        if (!appointment.isNull() && appointment.is<JsonObject>()) {
            JsonObject value = appointment.as<JsonObject>();
            candidate.hasAppointment = true;
            candidate.appointmentTime = value["time"] | "";
            candidate.appointmentDoctor = value["doctor"] | "";
        }
        result.push_back(candidate);
    }
    return result;
}

String serverError(const JsonDocument &doc, int status) {
    String message = doc["error"] | "";
    if (!message.isEmpty()) return message;
    if (status == 401) return "Phien da het, vui long bat dau lai";
    if (status == 403) return "Kiosk chua duoc cap phep";
    if (status == 429) return "Thao tac qua nhanh, vui long thu lai";
    if (status > 0) return "Loi may chu (" + String(status) + ")";
    return "Khong ket noi duoc may chu";
}

}  // namespace

void KioskApi::begin(const String &baseUrl, const String &token, const String &clinicCode) {
    _baseUrl = baseUrl;
    while (_baseUrl.endsWith("/")) _baseUrl.remove(_baseUrl.length() - 1);
    _token = token;
    _clinicCode = clinicCode;
}

bool KioskApi::getConfig(KioskConfig &out, String &error) {
    JsonDocument doc;
    if (!send("GET", "/api/public/kiosk/config?k=" + _token, "", doc, error)) return false;

    out.name = doc["name"] | "";
    out.clinic = doc["clinic"] | "";
    out.paperStatus = doc["paper_status"] | "ok";
    out.idleSeconds = doc["idle_seconds"] | KIOSK_DEFAULT_IDLE_SECONDS;
    out.rooms.clear();
    for (JsonObject row : doc["rooms"].as<JsonArray>()) {
        KioskRoom room;
        room.code = row["code"] | "";
        room.name = row["name"] | "";
        room.kind = row["kind"] | "";
        if (!room.code.isEmpty()) out.rooms.push_back(room);
    }
    return true;
}

bool KioskApi::identify(
        const String &idNumber, const String &phone, KioskIdentify &out, String &error) {
    JsonDocument body;
    if (!idNumber.isEmpty()) body["id_number"] = idNumber;
    if (!phone.isEmpty()) body["phone"] = phone;

    JsonDocument doc;
    out = KioskIdentify();
    if (!post("/api/public/kiosk/identify", body, doc, error)) {
        out.fatal = _status == 403;
        return false;
    }
    out.found = doc["found"] | false;
    if (!out.found) return true;
    out.session = doc["session"] | "";
    out.candidates = parseCandidates(doc["candidates"].as<JsonArray>());
    return true;
}

bool KioskApi::createTicket(
        const String &session,
        int choice,
        const String &payer,
        const String &room,
        bool useAppointment,
        KioskTicket &out,
        String &error) {
    JsonDocument body;
    body["session"] = session;
    body["choice"] = choice;
    body["payer"] = payer;
    if (!room.isEmpty()) body["room"] = room;
    if (useAppointment) body["use_appointment"] = true;
    body["origin"] = _baseUrl;

    JsonDocument doc;
    out = KioskTicket();
    if (!post("/api/public/kiosk/ticket", body, doc, error)) return false;
    out.duplicate = doc["duplicate"] | false;
    if (out.duplicate) return true;
    out.displayNo = doc["display_no"] | "";
    out.room = doc["room"] | "";
    out.patientsAhead = doc["patients_ahead"] | 0;
    out.qrUrl = doc["qr_url"] | "";
    out.code = doc["code"] | "";
    out.patientCode = doc["patient_code"] | "";
    out.timingWarning = doc["timing_warning"] | "";
    out.issuedAt = doc["issued_at"] | "";
    return true;
}

bool KioskApi::quickRegister(
        const String &fullName,
        const String &dob,
        const String &gender,
        const String &phone,
        KioskRegister &out,
        String &error) {
    JsonDocument body;
    body["full_name"] = fullName;
    body["dob"] = dob;
    body["gender"] = gender;
    body["phone"] = phone;
    body["consent"] = true;

    JsonDocument doc;
    out = KioskRegister();
    if (!post("/api/public/kiosk/register", body, doc, error)) return false;
    out.created = doc["created"] | false;
    out.desk = doc["desk"] | false;
    out.session = doc["session"] | "";
    out.candidates = parseCandidates(doc["candidates"].as<JsonArray>());
    return true;
}

bool KioskApi::report(const String &kind, const String &note, String &error) {
    JsonDocument body;
    body["kind"] = kind;
    if (!note.isEmpty()) body["note"] = note;
    JsonDocument doc;
    return post("/api/public/kiosk/report", body, doc, error);
}

bool KioskApi::post(const char *path, JsonDocument &body, JsonDocument &doc, String &error) {
    body["k"] = _token;
    String payload;
    serializeJson(body, payload);
    return send("POST", path, payload, doc, error);
}

bool KioskApi::send(
        const char *method,
        const String &path,
        const String &body,
        JsonDocument &doc,
        String &error) {
    _error = "";
    _status = 0;

    HTTPClient http;
    http.setTimeout(KIOSK_HTTP_TIMEOUT_MS);
    const String url = _baseUrl + path;
    bool begun = false;
    if (url.startsWith("https://")) {
#ifdef KIOSK_CA_CERT
        _secure.setCACert(KIOSK_CA_CERT);
#else
        _secure.setInsecure();
#endif
        begun = http.begin(_secure, url);
    } else {
        begun = http.begin(_plain, url);
    }
    if (!begun) {
        _error = "Khong mo duoc ket noi HTTP";
        error = _error;
        return false;
    }

    if (!_clinicCode.isEmpty()) http.addHeader("X-Clinic", _clinicCode);
    http.addHeader("Accept", "application/json");

    int code = 0;
    if (strcmp(method, "GET") == 0) {
        code = http.GET();
    } else {
        http.addHeader("Content-Type", "application/json");
        code = http.POST(body);
    }
    _status = code;

    String payload = http.getString();
    http.end();

    if (!payload.isEmpty()) {
        DeserializationError jsonError = deserializeJson(doc, payload);
        if (jsonError) {
            _error = "Phan hoi may chu khong hop le";
            error = _error;
            return false;
        }
    }

    if (code < 200 || code >= 300) {
        _error = serverError(doc, code);
        error = _error;
        return false;
    }
    return true;
}
