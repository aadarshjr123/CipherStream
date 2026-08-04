import json
import os

import requests

OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434/api/generate")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "mistral")

def ask_ai(prompt):
    try:
        response = requests.post(OLLAMA_URL, json={
            "model": OLLAMA_MODEL,
            "prompt": prompt,
            "stream": False
        }, timeout=30)

        response.raise_for_status()
        return response.json().get("response", "").strip()

    except (requests.RequestException, ValueError) as e:
        print("AI ERROR:", e)
        return ""


def enhance_title(title):
    prompt = f"""
Return ONLY the correct movie title.

No explanation.
No extra words.

Input: {title}
Output:
"""

    result = ask_ai(prompt)

    result = result.split("\n")[0].strip().replace('"', '')

    if len(result) < 3:
        return title

    return result


def suggest_folder(title):
    prompt = f"""
Pick ONE category for this movie.

Movie: {title}

Options: Action, Drama, Comedy, Sci-Fi, Thriller, Horror, Romance

Return ONLY the category name.
No explanation.
"""

    result = ask_ai(prompt)

    result = result.split("\n")[0].strip().replace('"', '')

    return result

def generate_keywords(title):
    prompt = f"""
Generate search keywords for this movie:

{title}

Return comma separated words only.
"""

    result = ask_ai(prompt)
    return [k.strip() for k in result.split(",")]


def get_metadata(title, year):
    prompt = f"""
Return ONLY JSON.

Movie: {title}
Year: {year}

Format:
{{
  "genre": ["Action", "Drama"],
  "description": "Short 1 line summary"
}}
"""

    result = ask_ai(prompt)

    try:
        return json.loads(result)
    except json.JSONDecodeError:
        return {"genre": [], "description": ""}
