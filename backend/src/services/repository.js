import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { demoData, setDemoData } from '../data/demo.data.js';
import { models } from '../models/index.js';
import { env } from '../config/env.js';

const allowedCollections = new Set(Object.keys(models));
const MAX_MEMORY_VEHICLE_LOCATIONS = 5000;
export const isDatabaseConnected = () => mongoose.connection.readyState === 1;

function collection(name) {
  if (!allowedCollections.has(name)) throw new Error(`Unknown data collection: ${name}`);
  return name;
}

function connectedModel(name) {
  collection(name);
  if (env.MONGODB_URI && !isDatabaseConnected()) {
    throw Object.assign(new Error('Configured MongoDB is unavailable.'), { statusCode: 503 });
  }
  return isDatabaseConnected();
}

function serialize(value) {
  if (!value) return value;
  const plain = typeof value.toObject === 'function' ? value.toObject() : value;
  if (Array.isArray(plain)) return plain.map(serialize);
  return plain;
}

function normalizeFilterValue(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

function toComparable(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value)) && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return Date.parse(value);
  }
  return value;
}

function matchesMemoryFilter(record, safeFilters) {
  return Object.entries(safeFilters).every(([key, rawTarget]) => {
    const recordVal = record?.[key];
    if (rawTarget && typeof rawTarget === 'object' && !Array.isArray(rawTarget) && !(rawTarget instanceof Date)) {
      if (Array.isArray(rawTarget.$in)) {
        return rawTarget.$in.some((item) => String(recordVal) === String(item));
      }
      const left = toComparable(recordVal);
      if (left == null) return false;
      if (rawTarget.$gte !== undefined && left < toComparable(rawTarget.$gte)) return false;
      if (rawTarget.$gt !== undefined && left <= toComparable(rawTarget.$gt)) return false;
      if (rawTarget.$lte !== undefined && left > toComparable(rawTarget.$lte)) return false;
      if (rawTarget.$lt !== undefined && left >= toComparable(rawTarget.$lt)) return false;
      return true;
    }
    const target = normalizeFilterValue(rawTarget);
    if (typeof target === 'boolean') return Boolean(recordVal) === target;
    return String(recordVal) === String(target);
  });
}

function sortMemoryRecords(records, sort) {
  if (!sort || typeof sort !== 'object') return records;
  const entries = Object.entries(sort);
  if (!entries.length) return records;
  return [...records].sort((left, right) => {
    for (const [field, direction] of entries) {
      const dir = direction === -1 || direction === 'desc' ? -1 : 1;
      const a = left?.[field];
      const b = right?.[field];
      if (a === b) continue;
      if (a == null) return 1;
      if (b == null) return -1;
      const aVal = a instanceof Date ? a.getTime() : a;
      const bVal = b instanceof Date ? b.getTime() : b;
      if (aVal < bVal) return -1 * dir;
      if (aVal > bVal) return 1 * dir;
    }
    return 0;
  });
}

function withGeoPoint(name, values) {
  if (!values || typeof values !== 'object') return values;
  if (name === 'stops' || name === 'buses') {
    const { lat, lng } = values.location ?? {};
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { ...values, geo: { type: 'Point', coordinates: [lng, lat] } };
    }
  }
  if (name === 'vehicleLocations') {
    const { lat, lng } = values;
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { ...values, geo: { type: 'Point', coordinates: [lng, lat] } };
    }
  }
  return values;
}

function cleanFilters(filters = {}) {
  return Object.fromEntries(
    Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => [key, normalizeFilterValue(value)]),
  );
}

export async function listRecords(name, filters = {}, options = {}) {
  const useMongo = connectedModel(name);
  const safeFilters = cleanFilters(filters);
  const limit = Math.min(Math.max(1, Number(options.limit) || 500), 1000);
  const skip = Math.max(0, Number(options.skip) || 0);
  const sort = options.sort;

  if (useMongo) {
    let query = models[name].find(safeFilters);
    if (sort) query = query.sort(sort);
    if (skip) query = query.skip(skip);
    query = query.limit(limit).lean();
    return await query;
  }

  let matched = (demoData[name] ?? []).filter((record) => matchesMemoryFilter(record, safeFilters));
  if (sort) matched = sortMemoryRecords(matched, sort);
  return matched.slice(skip, skip + limit);
}

export async function countRecords(name, filters = {}) {
  const useMongo = connectedModel(name);
  const safeFilters = cleanFilters(filters);
  if (useMongo) return models[name].countDocuments(safeFilters);
  return (demoData[name] ?? []).filter((record) => matchesMemoryFilter(record, safeFilters)).length;
}

export async function listRecordsPaginated(name, filters = {}, { page = 1, limit = 50, sort = { createdAt: -1 } } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(Math.max(1, Number(limit) || 50), 200);
  const skip = (safePage - 1) * safeLimit;
  const [items, total] = await Promise.all([
    listRecords(name, filters, { limit: safeLimit, skip, sort }),
    countRecords(name, filters),
  ]);
  return { items, total, page: safePage, limit: safeLimit, pages: Math.max(1, Math.ceil(total / safeLimit)) };
}

export async function findOneRecord(name, filters = {}) {
  const useMongo = connectedModel(name);
  const safeFilters = cleanFilters(filters);
  if (useMongo) return serialize(await models[name].findOne(safeFilters).lean());
  return (demoData[name] ?? []).find((record) => matchesMemoryFilter(record, safeFilters)) ?? null;
}

export async function getRecord(name, id) {
  const useMongo = connectedModel(name);
  if (useMongo) return serialize(await models[name].findById(id).lean());
  return (demoData[name] ?? []).find((record) => String(record._id) === String(id)) ?? null;
}

export async function createRecord(name, values) {
  const useMongo = connectedModel(name);
  const payload = withGeoPoint(name, values);
  if (useMongo) return serialize(await models[name].create(payload));
  const now = new Date();
  const record = {
    _id: payload._id ?? `${name}-${randomUUID().slice(0, 8)}`,
    ...payload,
    createdAt: payload.createdAt ?? now,
    updatedAt: payload.updatedAt ?? now,
  };
  let nextRecords = [...(demoData[name] ?? []), record];
  if (name === 'vehicleLocations' && nextRecords.length > MAX_MEMORY_VEHICLE_LOCATIONS) {
    nextRecords = nextRecords.slice(nextRecords.length - MAX_MEMORY_VEHICLE_LOCATIONS);
  }
  setDemoData(name, nextRecords);
  return record;
}

export async function updateRecord(name, id, values) {
  const useMongo = connectedModel(name);
  const { _id: _ignored, ...rest } = values ?? {};
  const payload = withGeoPoint(name, rest);
  if (useMongo) return serialize(await models[name].findByIdAndUpdate(id, payload, { new: true, runValidators: true }).lean());
  const records = demoData[name] ?? [];
  const index = records.findIndex((record) => String(record._id) === String(id));
  if (index < 0) return null;
  const updated = { ...records[index], ...payload, updatedAt: new Date() };
  setDemoData(name, records.map((record, i) => (i === index ? updated : record)));
  return updated;
}

export async function removeRecord(name, id) {
  const useMongo = connectedModel(name);
  if (useMongo) return (await models[name].findByIdAndDelete(id).lean()) != null;
  const records = demoData[name] ?? [];
  const kept = records.filter((record) => String(record._id) !== String(id));
  const removed = kept.length !== records.length;
  if (removed) setDemoData(name, kept);
  return removed;
}
