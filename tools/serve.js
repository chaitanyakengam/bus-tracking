/*
 * Zero-dependency static server for local development.
 *
 * ES modules cannot be loaded from file://, so run:
 *   npm run serve
 * then open http://localhost:8000
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const ROOT = resolve(process.cwd());
const PORT = Number(process.env.PORT || 8000);
const HOST = process.env.HOST || "127.0.0.1";

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".map": "application/json; charset=utf-8"
};

function send(response, status, text, contentType = "text/plain; charset=utf-8") {
    response.writeHead(status, {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff"
    });
    response.end(text);
}

async function fileInfo(path) {
    try {
        const info = await stat(path);

        return info.isFile() ? info : null;
    } catch (error) {
        return null;
    }
}

const server = createServer(async (request, response) => {
    try {
        if (request.method !== "GET" && request.method !== "HEAD") {
            send(response, 405, "Method not allowed");
            return;
        }

        const url = new URL(
            request.url || "/",
            "http://" + (request.headers.host || "localhost")
        );

        let pathname = decodeURIComponent(url.pathname);

        if (pathname.includes("\0")) {
            send(response, 400, "Bad request");
            return;
        }

        if (pathname.endsWith("/")) pathname += "index.html";

        let filePath = resolve(ROOT, "." + pathname);

        if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
            send(response, 403, "Forbidden");
            return;
        }

        let info = await fileInfo(filePath);

        // Support clean URLs such as /track-bus -> /track-bus.html
        if (!info && !pathname.includes(".")) {
            const cleanPath = resolve(ROOT, "." + pathname + ".html");

            if (cleanPath.startsWith(ROOT + sep)) {
                const cleanInfo = await fileInfo(cleanPath);

                if (cleanInfo) {
                    filePath = cleanPath;
                    info = cleanInfo;
                }
            }
        }

        if (!info) {
            send(response, 404, "Not found");
            return;
        }

        const contentType =
            MIME_TYPES[extname(filePath).toLowerCase()] ||
            "application/octet-stream";

        response.writeHead(200, {
            "Content-Type": contentType,
            "Content-Length": info.size,
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
        });

        if (request.method === "HEAD") {
            response.end();
            return;
        }

        createReadStream(filePath).pipe(response);
    } catch (error) {
        console.error("[serve]", error);
        send(response, 500, "Internal server error");
    }
});

server.listen(PORT, HOST, () => {
    console.log(
        "CampusBus dev server: http://" + HOST + ":" + PORT
    );
    console.log("Press Ctrl+C to stop.");
});
