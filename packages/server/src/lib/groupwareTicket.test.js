import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupwareTicketConfig, safeRedirectPath, requestGroupwareTicket, normalizeCorporationName, pickCommUser } from './groupwareTicket.js';

describe('groupwareTicketConfig', () => {
  it('시크릿이 없거나 예시 값이면 null', () => {
    assert.equal(groupwareTicketConfig({}), null);
    assert.equal(groupwareTicketConfig({ INTEGRATION_SHARED_SECRET: 'CHANGE_ME_openssl_rand_hex_32' }), null);
  });
  it('주소 기본값과 끝 슬래시 제거', () => {
    assert.equal(groupwareTicketConfig({ INTEGRATION_SHARED_SECRET: 's' }).apiUrl, 'http://host.docker.internal:3101');
    assert.equal(groupwareTicketConfig({ INTEGRATION_SHARED_SECRET: 's', GROUPWARE_API_URL: 'http://x:1/' }).apiUrl, 'http://x:1');
  });
});

describe('safeRedirectPath', () => {
  it('내부 경로만 허용', () => {
    assert.equal(safeRedirectPath('/mail'), '/mail');
    assert.equal(safeRedirectPath('//evil.com'), null);
    assert.equal(safeRedirectPath('https://evil.com'), null);
    assert.equal(safeRedirectPath('/a\\b'), null);
    assert.equal(safeRedirectPath(''), null);
    assert.equal(safeRedirectPath(undefined), null);
  });
});

describe('requestGroupwareTicket', () => {
  const config = { secret: 'sec', apiUrl: 'http://gw' };
  it('헤더·본문을 만들어 티켓을 돌려준다', async () => {
    /** @type {Array<{url: string, init: RequestInit}>} */
    const requests = [];
    const fetchImpl = async (url, init) => {
      requests.push({ url: String(url), init });
      return new Response(JSON.stringify({ ticket: 'T', expiresInMs: 30000 }));
    };
    const r = await requestGroupwareTicket('42', '/mail', { config, fetchImpl });
    assert.equal(r.ticket, 'T');
    assert.equal(requests.length, 1);
    const seen = requests[0];
    assert.equal(seen.url, 'http://gw/api/sso/ticket');
    assert.equal(new Headers(seen.init.headers).get('x-internal-secret'), 'sec');
    assert.deepEqual(JSON.parse(String(seen.init.body)), { commUserId: '42', redirect: '/mail' });
  });
  it('위험한 redirect는 null로 바꿔 보낸다', async () => {
    /** @type {Array<{redirect: string | null}>} */
    const bodies = [];
    const fetchImpl = async (_u, init) => { bodies.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ticket: 'T' })); };
    await requestGroupwareTicket('1', 'https://evil.com', { config, fetchImpl });
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].redirect, null);
  });
  it('HTTP 오류·설정 없음은 던진다', async () => {
    await assert.rejects(requestGroupwareTicket('1', null, { config, fetchImpl: async () => new Response(null, { status: 503 }) }), /HTTP_503/);
    await assert.rejects(requestGroupwareTicket('1', null, { config: null }), /NOT_CONFIGURED/);
  });
});

describe('법인 이름으로 계정 고르기', () => {
  const rows = [
    { comm_user_id: '1', corporation_name: '씨에스아이엔테크' },
    { comm_user_id: '62', corporation_name: '천수' },
    { comm_user_id: '65', corporation_name: '씨에스산전' },
  ];
  it('(주)·㈜ 표기를 무시하고 비교한다', () => {
    assert.equal(normalizeCorporationName('(주)천수'), '천수');
    assert.equal(normalizeCorporationName('㈜ 씨에스산전'), '씨에스산전');
    assert.equal(normalizeCorporationName('주식회사 천수'), '천수');
  });
  it('소속 법인과 이름이 맞는 계정을 고른다', () => {
    assert.equal(pickCommUser(rows, '(주)천수'), '62');
    assert.equal(pickCommUser(rows, '㈜씨에스산전'), '65');
  });
  it('맞는 법인이 없거나 이름을 모르면 가장 작은 id', () => {
    assert.equal(pickCommUser(rows, '없는법인'), '1');
    assert.equal(pickCommUser(rows, null), '1');
  });
  it('계정이 없으면 null', () => {
    assert.equal(pickCommUser([], '천수'), null);
  });
});
