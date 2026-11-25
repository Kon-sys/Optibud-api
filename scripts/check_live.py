import argparse
from datetime import date
from http.cookiejar import CookieJar
import json
from pathlib import Path
from urllib.request import HTTPCookieProcessor, Request, build_opener

ORIGIN = "http://127.0.0.1:3300"
opener = build_opener(HTTPCookieProcessor(CookieJar()))
csrf = None


def call(path, body=None):
    headers = {"Origin": ORIGIN, "Content-Type": "application/json"}
    if csrf:
        headers["X-CSRF-Token"] = csrf
    request = Request(ORIGIN + "/api" + path, headers=headers, data=json.dumps(body).encode() if body is not None else None)
    with opener.open(request, timeout=80) as response:
        return json.load(response)


def main():
    global csrf
    parser = argparse.ArgumentParser()
    parser.add_argument("--ai", action="store_true")
    args = parser.parse_args()
    password = (Path(__file__).resolve().parents[1] / ".runtime/demo-password").read_text().strip()
    login = call("/auth/login", {"email": "demo@optibud.local", "password": password})
    assert login["user"]["display_name"] == "Алексей"
    csrf = call("/auth/csrf")["csrf_token"]
    family = call("/households/current")
    base = "/households/" + family["id"]
    month = str(date.today())[:7]
    result = call(base + "/analytics/processed?month=" + month)
    print("Spark:", result, flush=True)
    forecast = call(base + "/forecasts/recalculate", {})
    print("Forecast:", {k: v for k, v in forecast.items() if k != "categories"}, flush=True)
    assert forecast["predicted_minor"] is not None
    anomalies = call(base + "/anomalies")["items"]
    recommendations = call(base + "/recommendations")
    print("Anomalies:", len(anomalies), "recommendations:", len(recommendations), flush=True)
    assert anomalies and recommendations
    system = call("/admin/system")
    print("Admin:", system["services"], "models:", len(system["models"]), flush=True)
    if args.ai:
        response = call(base + "/assistant/questions", {"question": "Объясни, что больше всего повлияло на бюджет в этом месяце."})
        print("Ollama:", response["available"], "facts:", len(response["facts"]), flush=True)
        assert response["available"] and response["facts"]


if __name__ == "__main__":
    main()
