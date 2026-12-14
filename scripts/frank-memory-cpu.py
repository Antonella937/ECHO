"""Private CPU completion worker for the ECHO Memory pilot.

Run with the existing llama-cpp-python environment. This process binds only
loopback and never reads the ECHO database or sends content to another service.
The model must be supplied by the operator; no automatic downloads.
"""
import argparse
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

MAX_REQUEST = 128_000

def make_handler(llm, model_id):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass  # No prompts, bodies or generated content in access logs.

        def send_json(self, status, data):
            payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            if self.path == "/health":
                self.send_json(200, {"ready": True, "model": model_id})
            else:
                self.send_json(404, {"error": "NOT_FOUND"})

        def do_POST(self):
            if self.path != "/v1/chat/completions":
                self.send_json(404, {"error": "NOT_FOUND"})
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= MAX_REQUEST:
                    raise ValueError()
                body = json.loads(self.rfile.read(size))
                if body.get("model") != model_id or body.get("stream", False):
                    raise ValueError()
                messages = body["messages"]
                if (not isinstance(messages, list) or len(messages) != 2 or
                    [m.get("role") for m in messages] != ["system", "user"] or
                    any(not isinstance(m.get("content"), str) for m in messages)):
                    raise ValueError()
                limit = body.get("max_tokens", 512)
                if type(limit) is not int or not 1 <= limit <= 1024:
                    raise ValueError()
                if body.get("response_format") != {"type": "json_object"}:
                    raise ValueError()
            except (ValueError, TypeError, KeyError, AttributeError):
                self.send_json(400, {"error": "INVALID_MEMORY_REQUEST"})
                return
            try:
                messages = [dict(m) for m in messages]
                messages[1]["content"] += "\n/no_think"
                result = llm.create_chat_completion(
                    messages=messages, max_tokens=limit, temperature=0,
                    response_format={"type": "json_object"}, model=model_id)
                choice = result["choices"][0]
                text = choice["message"]["content"]
                if choice["finish_reason"] == "length" or not isinstance(json.loads(text), dict):
                    raise ValueError()
                self.send_json(200, {"model": model_id, "choices": [
                    {"message": {"content": text}, "finish_reason": choice["finish_reason"]}]})
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception:
                self.send_json(503, {"error": "MEMORY_INFERENCE_FAILED"})
    return Handler

def main():
    from llama_cpp import Llama
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-path", required=True)
    parser.add_argument("--model-id", required=True)
    parser.add_argument("--port", type=int, default=17991)
    parser.add_argument("--threads", type=int, default=6)
    args = parser.parse_args()
    if not os.path.isfile(args.model_path) or not 1 <= args.threads <= 12:
        parser.error("invalid model path or thread count")
    llm = Llama(model_path=args.model_path, n_ctx=4096, n_threads=args.threads,
                n_threads_batch=args.threads, n_gpu_layers=0, verbose=False)
    with HTTPServer(("127.0.0.1", args.port), make_handler(llm, args.model_id)) as server:
        server.serve_forever()

if __name__ == "__main__":
    main()
