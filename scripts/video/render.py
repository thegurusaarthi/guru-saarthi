"""Render scripts/video/scan_demo.html to website/video/scan-demo.mp4 (and a poster), or stills for checking.

python3 scripts/video/render.py            -> full 12 s video at 30 fps
python3 scripts/video/render.py 1.8 4.5    -> stills at those seconds in /tmp/scan_stills
"""
import asyncio, base64, functools, http.server, os, subprocess, sys, threading
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "website", "video")
FPS, SECONDS = 30, 12

def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=HERE)
    h.log_message = lambda *a: None
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 8799), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s

async def main(stills):
    srv = serve()
    async with async_playwright() as p:
        br = await p.chromium.launch()
        pg = await (await br.new_context(viewport={"width": 1280, "height": 720})).new_page()
        await pg.goto("http://127.0.0.1:8799/scan_demo.html")
        await pg.evaluate("window.ready")
        if stills:
            os.makedirs("/tmp/scan_stills", exist_ok=True)
            for t in stills:
                data = await pg.evaluate(f"render({t})")
                open(f"/tmp/scan_stills/t{t}.jpg", "wb").write(base64.b64decode(data.split(",")[1]))
        else:
            os.makedirs(OUT, exist_ok=True)
            tmp = os.path.join(OUT, "scan-demo.part.mp4")
            ff = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg",
                                   "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
                                   "-movflags", "+faststart", "-an", tmp], stdin=subprocess.PIPE)
            for i in range(FPS * SECONDS):
                data = await pg.evaluate(f"render({i / FPS})")
                ff.stdin.write(base64.b64decode(data.split(",")[1]))
                if i == int(4.6 * FPS):
                    open(os.path.join(OUT, "scan-demo.jpg"), "wb").write(base64.b64decode(data.split(",")[1]))
            ff.stdin.close()
            if ff.wait() == 0:
                os.replace(tmp, os.path.join(OUT, "scan-demo.mp4"))
            else:
                sys.exit("ffmpeg failed")
        await br.close()
    srv.shutdown()

asyncio.run(main([float(x) for x in sys.argv[1:]]))
