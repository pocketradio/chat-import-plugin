const { SUPPORTED_HOSTS } = require("./constants");

function parseShareUrl(input) {
  let url;
  try {
    const raw = String(input || "").trim();
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error("Enter a valid ChatGPT share URL.");
  }

  const host = url.hostname.toLowerCase();
  if (!SUPPORTED_HOSTS.has(host)) throw new Error("Only chatgpt.com/share/... public links are supported.");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || !["share", "s"].includes(parts[0])) throw new Error("The link must look like https://chatgpt.com/share/<id>.");
  const id = parts[1];
  if (!/^[0-9a-f-]{8,64}$/i.test(id)) throw new Error("The share link has an invalid ID.");
  const normalizedId = id.toLowerCase();
  return { id: normalizedId, canonical: `https://chatgpt.com/share/${normalizedId}` };
}

module.exports = { parseShareUrl };
