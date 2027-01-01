#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <vector>

#include "config.h"

struct KioskRoom {
    String code;
    String name;
    String kind;
};

struct KioskConfig {
    String name;
    String clinic;
    String paperStatus;
    int idleSeconds = KIOSK_DEFAULT_IDLE_SECONDS;
    std::vector<KioskRoom> rooms;
};

struct KioskCandidate {
    int index = 0;
    String nameMasked;
    int birthYear = 0;
    bool bhytValid = false;
    bool hasAppointment = false;
    String appointmentTime;
    String appointmentDoctor;
};

struct KioskIdentify {
    bool found = false;
    bool fatal = false;
    String session;
    std::vector<KioskCandidate> candidates;
};

struct KioskTicket {
    bool duplicate = false;
    int patientsAhead = 0;
    String displayNo;
    String room;
    String qrUrl;
    String code;
    String patientCode;
    String timingWarning;
    String issuedAt;
};

struct KioskRegister {
    bool created = false;
    bool desk = false;
    String session;
    std::vector<KioskCandidate> candidates;
};

class KioskApi {
public:
    void begin(const String &baseUrl, const String &token, const String &clinicCode);

    bool getConfig(KioskConfig &out, String &error);
    bool identify(const String &idNumber, const String &phone, KioskIdentify &out, String &error);
    bool createTicket(
            const String &session,
            int choice,
            const String &payer,
            const String &room,
            bool useAppointment,
            KioskTicket &out,
            String &error);
    bool quickRegister(
            const String &fullName,
            const String &dob,
            const String &gender,
            const String &phone,
            KioskRegister &out,
            String &error);
    bool report(const String &kind, const String &note, String &error);

    int lastStatus() const { return _status; }
    const String &lastError() const { return _error; }

private:
    bool send(
            const char *method,
            const String &path,
            const String &body,
            JsonDocument &doc,
            String &error);
    bool post(const char *path, JsonDocument &body, JsonDocument &doc, String &error);

    String _baseUrl;
    String _token;
    String _clinicCode;
    String _error;
    int _status = 0;
    WiFiClient _plain;
    WiFiClientSecure _secure;
};
