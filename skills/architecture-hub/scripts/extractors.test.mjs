import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCode, extractTerraform, extractTfvars, extractReadmeSummary, extractOpenApi } from './lib/extractors.mjs';

test('Go route table and mux chains are detected', () => {
  const src = `var routes = Routes{
    Route{"Health",
      "GET",
      "/health",
      h},
  }
  router.Methods("POST").Path("/api/v1/items")`;
  const { endpoints } = extractCode('routes.go', src);
  assert.deepEqual(endpoints.map((e) => `${e.method} ${e.path}`).sort(), ['GET /health', 'POST /api/v1/items']);
});

test('Spring mappings combine class and method paths', () => {
  const src = `@RequestMapping("/api") class A { @GetMapping("/items") void a(){} }`;
  assert.deepEqual(extractCode('A.java', src).endpoints, [{ method: 'GET', path: '/api/items' }]);
});

test('Terraform ignores unresolved topic names', () => {
  const tf = `resource "google_pubsub_topic" "t" {\n  for_each = var.x\n  name = each.value.topic_name\n}\nresource "google_pubsub_topic" "u" {\n  name = "orders"\n}`;
  assert.deepEqual(extractTerraform(tf).topics, ['orders']);
});

test('tfvars yields topic names without environment suffix and reads nothing else', () => {
  const vars = `db_password = "secret"\npubsub_topics = {\n  a = {\n    "topic_name": "ORDERS-production"\n  }\n}\ninternal_subscriptions = { s = { subscription_name = "sub-production"\n subscription_topic = "ORDERS-production" } }`;
  const r = extractTfvars(vars);
  assert.deepEqual(r.topics, ['ORDERS']);
  assert.deepEqual(r.subscriptions, [{ name: 'sub', topic: 'ORDERS' }]);
  assert.ok(!JSON.stringify(r).includes('secret'));
});

test('README summary strips blockquote marker', () => {
  assert.equal(extractReadmeSummary('# T\n\n> Manages things\n\n## Setup'), 'Manages things');
});

test('OpenAPI YAML paths are listed', () => {
  const y = 'openapi: 3.0.0\npaths:\n  /a:\n    get:\n      x: 1\n    post:\n      x: 1\n';
  assert.deepEqual(extractOpenApi(y), [{ method: 'GET', path: '/a' }, { method: 'POST', path: '/a' }]);
});
