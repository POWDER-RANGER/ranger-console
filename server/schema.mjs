// Minimal, dependency-free JSON Schema validator for the subset Ranger contracts use.
// Unsupported keywords make compilation fail, so a contract never validates more loosely
// than it reads. Supported: type, enum, const, properties, required, additionalProperties,
// items, minItems, maxItems, minLength, maxLength, pattern, minimum, maximum, plus the
// annotation keywords listed below.
const supported = new Set(['type', 'enum', 'const', 'properties', 'required', 'additionalProperties',
  'items', 'minItems', 'maxItems', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum']);
const annotations = new Set(['$schema', '$id', 'title', 'description', 'default', 'examples',
  '$comment', 'contentMediaType', 'contentEncoding', 'readOnly', 'writeOnly', 'deprecated']);
const types = new Set(['null', 'boolean', 'object', 'array', 'number', 'integer', 'string']);

export class SchemaError extends Error {}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function check(schema, path) {
  if (schema === true || schema === false) return;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new SchemaError(`${path}: schema must be an object or boolean`);
  for (const key of Object.keys(schema)) {
    if (!supported.has(key) && !annotations.has(key)) throw new SchemaError(`${path}: unsupported keyword "${key}"`);
  }
  if (schema.type !== undefined) {
    const list = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!list.length || list.some(t => !types.has(t))) throw new SchemaError(`${path}: invalid type`);
  }
  if (schema.pattern !== undefined) {
    try { new RegExp(schema.pattern, 'u'); } catch { throw new SchemaError(`${path}: invalid pattern`); }
  }
  if (schema.required !== undefined && !(Array.isArray(schema.required) && schema.required.every(x => typeof x === 'string'))) {
    throw new SchemaError(`${path}: required must be a string array`);
  }
  for (const [key, child] of Object.entries(schema.properties || {})) check(child, `${path}.properties.${key}`);
  if (schema.additionalProperties !== undefined) check(schema.additionalProperties, `${path}.additionalProperties`);
  if (schema.items !== undefined) check(schema.items, `${path}.items`);
}

function validate(schema, value, path, errors) {
  if (errors.length >= 20) return;
  if (schema === true) return;
  if (schema === false) { errors.push(`${path}: not allowed`); return; }
  const actual = typeOf(value);
  if (schema.type !== undefined) {
    const list = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!list.includes(actual) && !(actual === 'integer' && list.includes('number'))) {
      errors.push(`${path}: expected ${list.join('|')}, got ${actual}`); return;
    }
  }
  if (schema.const !== undefined && JSON.stringify(schema.const) !== JSON.stringify(value)) errors.push(`${path}: must equal const`);
  if (schema.enum && !schema.enum.some(x => JSON.stringify(x) === JSON.stringify(value))) errors.push(`${path}: not in enum`);
  if (actual === 'string') {
    if (schema.minLength !== undefined && [...value].length < schema.minLength) errors.push(`${path}: too short`);
    if (schema.maxLength !== undefined && [...value].length > schema.maxLength) errors.push(`${path}: too long`);
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${path}: pattern mismatch`);
  }
  if (actual === 'integer' || actual === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: below minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: above maximum`);
  }
  if (actual === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path}: too few items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path}: too many items`);
    if (schema.items !== undefined) value.forEach((item, i) => validate(schema.items, item, `${path}[${i}]`, errors));
  }
  if (actual === 'object') {
    for (const key of schema.required || []) if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: required`);
    const props = schema.properties || {};
    for (const [key, child] of Object.entries(value)) {
      if (Object.hasOwn(props, key)) validate(props[key], child, `${path}.${key}`, errors);
      else if (schema.additionalProperties !== undefined) validate(schema.additionalProperties, child, `${path}.${key}`, errors);
    }
  }
}

export function compile(schema, name = 'schema') {
  check(schema, name);
  return value => {
    const errors = [];
    validate(schema, value, '$', errors);
    return { valid: errors.length === 0, errors };
  };
}
