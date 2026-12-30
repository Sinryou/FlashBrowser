// Response header objects from Electron keep the casing the server sent, so
// header names have to be looked up case-insensitively.

function findHeaderName(headers, name) {
  if (!headers || typeof headers !== 'object') return null;
  const lower = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return key;
  }
  return null;
}

function getHeaderValues(headers, name) {
  const key = findHeaderName(headers, name);
  if (key === null) return [];
  const raw = headers[key];
  if (Array.isArray(raw)) return raw;
  return raw === undefined ? [] : [raw];
}

function getHeaderValue(headers, name) {
  const values = getHeaderValues(headers, name);
  return values.length > 0 ? String(values[0] || '') : '';
}

function hasHeader(headers, name) {
  return findHeaderName(headers, name) !== null;
}

module.exports = {
  getHeaderValues,
  getHeaderValue,
  hasHeader
};
