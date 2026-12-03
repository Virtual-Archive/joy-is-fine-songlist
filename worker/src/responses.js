const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

export function ok(data = {}, extraHeaders = {}) {
  return json({ success: true, ...data }, 200, extraHeaders);
}

export function fail(status, code, message, extraHeaders = {}) {
  return json(
    { success: false, error: { code, message } },
    status,
    extraHeaders,
  );
}

export function methodNotAllowed(allow) {
  return fail(405, "method_not_allowed", "请求方法不允许", { Allow: allow });
}

export function noContent(extraHeaders = {}) {
  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}
