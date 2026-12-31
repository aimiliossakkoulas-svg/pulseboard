import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pulseboard-collaborations-'));
process.env.STORE_FILE_PATH = path.join(directory, 'store.json');
process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:1/socialdb';
const { default: app } = await import('./index.js');

async function request(base, url, method = 'GET', token, body) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, data: await response.json() };
}

test('confirmed B2B work earns reputation without exposing private data or allowing paid or self-confirmation', async (t) => {
  const server = app.listen(0);
  t.after(() => { server.close(); fs.rmSync(directory, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const accounts = [];
  for (const name of ['Track Alpha', 'Track Beta', 'Track Gamma', 'Track Delta', 'Track Epsilon', 'Track Zeta']) {
    const slug = name.toLowerCase().replaceAll(' ', '-');
    const signup = await request(base, '/api/auth/signup', 'POST', null, {
      name, email: `owner@${slug}.example`, password: 'test-password-123', role: 'Founder', companyName: name, companyDomain: `${slug}.example`
    });
    assert.equal(signup.status, 201);
    accounts.push(signup.data);
    const onboard = await request(base, '/api/companies/onboarding', 'POST', signup.data.token, {
      companyName: name, sector: 'SaaS', summary: 'A company for collaboration reputation tests.', metricsSharing: 'private',
      metrics: [{ metricKey: 'growth_percent', metricValue: 99 }]
    });
    assert.equal(onboard.status, 201);
    assert.equal(onboard.data.company.rank.score, 0);
  }

  const [alpha, beta, gamma] = accounts;
  const pathFor = (id) => `/api/companies/${id}/collaborations`;
  const profile = (id, token) => request(base, `/api/companies/${id}/profile`, 'GET', token);
  const ranked = () => request(base, '/api/companies/ranked');
  const body = { partnerCompanyId: beta.user.companyId, title: 'Joint launch', description: 'Delivered a launch together.', type: 'project', evidenceUrl: 'https://example.com/proof' };
  assert.equal((await request(base, pathFor(alpha.user.companyId), 'POST', null, body)).status, 401);
  assert.equal((await request(base, pathFor(alpha.user.companyId), 'POST', beta.token, body)).status, 403);
  assert.equal((await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, partnerCompanyId: alpha.user.companyId })).status, 400);
  assert.equal((await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, evidenceUrl: 'http://example.com' })).status, 400);
  assert.equal((await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, evidenceUrl: 'https://user:password@example.com' })).status, 400);
  const created = await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, body);
  assert.equal(created.status, 201);
  const record = created.data;
  assert.equal(record.status, 'pending');
  assert.equal((await profile(alpha.user.companyId)).data.collaborations.length, 0);
  assert.equal((await profile(alpha.user.companyId, alpha.token)).data.collaborations[0].status, 'pending');
  assert.equal((await profile(beta.user.companyId, beta.token)).data.collaborations[0].id, record.id);
  assert.equal((await profile(gamma.user.companyId, gamma.token)).data.collaborations.length, 0);
  assert.equal((await request(base, `${pathFor(alpha.user.companyId)}/${record.id}`, 'PATCH', alpha.token, { status: 'confirmed' })).status, 404);
  assert.equal((await request(base, `${pathFor(beta.user.companyId)}/${record.id}`, 'PATCH', gamma.token, { status: 'confirmed' })).status, 403);
  assert.equal((await request(base, `${pathFor(beta.user.companyId)}/${record.id}`, 'PATCH', beta.token, { status: 'confirmed', rating: 6 })).status, 400);
  assert.equal((await request(base, `${pathFor(beta.user.companyId)}/${record.id}`, 'PATCH', beta.token, { status: 'declined', rating: 5 })).status, 400);
  assert.equal((await request(base, `${pathFor(beta.user.companyId)}/${record.id}`, 'PATCH', beta.token, { status: 'confirmed', rating: 5 })).status, 200);
  assert.equal((await request(base, `${pathFor(beta.user.companyId)}/${record.id}`, 'PATCH', beta.token, { status: 'declined' })).status, 409);
  const publicProfile = await profile(alpha.user.companyId);
  assert.equal(publicProfile.data.collaborations.length, 1);
  assert.equal(publicProfile.data.collaborations[0].evidenceUrl, 'https://example.com/proof');
  assert.equal(publicProfile.data.company.rank.score, 44);
  assert.equal(publicProfile.data.company.growth, 'Private');
  assert.equal((await profile(beta.user.companyId)).data.company.rank.score, 14);
  assert.equal((await profile(gamma.user.companyId)).data.company.rank.position, null);
  assert.equal((await ranked()).data.find((entry) => entry.id === alpha.user.companyId).rank.position, 1);

  const duplicate = await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, title: 'Another project' });
  await request(base, `${pathFor(beta.user.companyId)}/${duplicate.data.id}`, 'PATCH', beta.token, { status: 'confirmed' });
  assert.equal((await profile(alpha.user.companyId)).data.company.rank.score, 44);
  assert.equal((await profile(alpha.user.companyId)).data.company.rank.trackRecord.confirmedCount, 2);
  const declined = await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, partnerCompanyId: gamma.user.companyId });
  await request(base, `${pathFor(gamma.user.companyId)}/${declined.data.id}`, 'PATCH', gamma.token, { status: 'declined' });
  assert.equal((await profile(alpha.user.companyId)).data.collaborations.length, 2);
  assert.equal((await profile(alpha.user.companyId, alpha.token)).data.collaborations.some((entry) => entry.status === 'declined'), false);
  assert.equal((await request(base, '/api/notifications', 'GET', beta.token)).data.some((entry) => entry.type === 'collaboration-request'), true);

  for (const partner of accounts.slice(2)) {
    const item = await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, partnerCompanyId: partner.user.companyId });
    await request(base, `${pathFor(partner.user.companyId)}/${item.data.id}`, 'PATCH', partner.token, { status: 'confirmed', rating: 5 });
  }
  const capped = (await profile(alpha.user.companyId)).data.company.rank;
  assert.equal(capped.trackRecord.distinctPartners, 5);
  assert.equal(capped.score, 100);
  const extra = await request(base, pathFor(alpha.user.companyId), 'POST', alpha.token, { ...body, partnerCompanyId: gamma.user.companyId });
  await request(base, `${pathFor(gamma.user.companyId)}/${extra.data.id}`, 'PATCH', gamma.token, { status: 'confirmed', rating: 1 });
  const updated = (await profile(alpha.user.companyId)).data.company.rank;
  assert.equal(updated.trackRecord.distinctPartners, 5);
  assert.equal(updated.score, 95.2);
  assert.equal(JSON.parse(fs.readFileSync(process.env.STORE_FILE_PATH, 'utf8')).collaborations.length, 8);
});
