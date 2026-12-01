import {
  DEFAULT_AUTHORIZATION_PREFIX,
  generateAuthCodeSnippets,
  resolveCredentialLocation,
} from './generateAuthCodeSnippets';

const KEY = 'YOUR_API_KEY';
const HOST = 'api.example.com';
const URL = `https://${HOST}/api/v1/example`;

const allSnippets = (credentials?: Parameters<typeof generateAuthCodeSnippets>[2]) =>
  Object.values(generateAuthCodeSnippets(KEY, HOST, credentials));

describe('resolveCredentialLocation', () => {
  it('defaults to a Bearer Authorization header when no credentials are set', () => {
    expect(resolveCredentialLocation(KEY)).toEqual({
      in: 'header',
      name: 'Authorization',
      value: `${DEFAULT_AUTHORIZATION_PREFIX} ${KEY}`,
    });
  });

  it('defaults to Bearer when authorizationHeader is set without a prefix', () => {
    expect(resolveCredentialLocation(KEY, { authorizationHeader: {} })).toEqual({
      in: 'header',
      name: 'Authorization',
      value: `Bearer ${KEY}`,
    });
    expect(resolveCredentialLocation(KEY, { authorizationHeader: { prefix: '  ' } }).value).toBe(
      `Bearer ${KEY}`,
    );
  });

  it('uses the configured Authorization prefix', () => {
    expect(resolveCredentialLocation(KEY, { authorizationHeader: { prefix: 'APIKEY' } })).toEqual({
      in: 'header',
      name: 'Authorization',
      value: `APIKEY ${KEY}`,
    });
  });

  it('uses a custom header when configured', () => {
    expect(resolveCredentialLocation(KEY, { customHeader: { name: 'X-API-Key' } })).toEqual({
      in: 'header',
      name: 'X-API-Key',
      value: KEY,
    });
  });

  it('uses a query string parameter when configured', () => {
    expect(resolveCredentialLocation(KEY, { queryString: { name: 'api_key' } })).toEqual({
      in: 'query',
      name: 'api_key',
      value: KEY,
    });
  });

  it('uses a cookie when configured', () => {
    expect(resolveCredentialLocation(KEY, { cookie: { name: 'session' } })).toEqual({
      in: 'cookie',
      name: 'session',
      value: KEY,
    });
  });

  it('prefers authorizationHeader over other locations, matching Authorino', () => {
    const location = resolveCredentialLocation(KEY, {
      authorizationHeader: { prefix: 'APIKEY' },
      customHeader: { name: 'X-API-Key' },
    });
    expect(location).toEqual({ in: 'header', name: 'Authorization', value: `APIKEY ${KEY}` });
  });

  it('ignores locations that have no name', () => {
    expect(resolveCredentialLocation(KEY, { customHeader: {} }).name).toBe('Authorization');
    expect(resolveCredentialLocation(KEY, { queryString: { name: '' } }).name).toBe(
      'Authorization',
    );
  });
});

describe('generateAuthCodeSnippets', () => {
  it('keeps the Bearer scheme when the APIKey has no auth scheme', () => {
    for (const snippet of allSnippets()) {
      expect(snippet).toContain(URL);
      expect(snippet).toContain(`Bearer ${KEY}`);
    }
  });

  it('renders the configured Authorization prefix in every language', () => {
    for (const snippet of allSnippets({ authorizationHeader: { prefix: 'APIKEY' } })) {
      expect(snippet).toContain(`APIKEY ${KEY}`);
      expect(snippet).not.toContain('Bearer');
    }
  });

  it('renders a custom header without an Authorization header', () => {
    const snippets = generateAuthCodeSnippets(KEY, HOST, { customHeader: { name: 'X-API-Key' } });

    expect(snippets.curl).toContain(`-H "X-API-Key: ${KEY}"`);
    expect(snippets.nodejs).toContain(`'X-API-Key': '${KEY}'`);
    expect(snippets.python).toContain(`"X-API-Key": "${KEY}"`);
    expect(snippets.go).toContain(`req.Header.Add("X-API-Key", "${KEY}")`);
    for (const snippet of Object.values(snippets)) {
      expect(snippet).not.toContain('Authorization');
      expect(snippet).not.toContain('Bearer');
    }
  });

  it('renders a query string parameter instead of a header', () => {
    const snippets = generateAuthCodeSnippets(KEY, HOST, { queryString: { name: 'api_key' } });

    expect(snippets.curl).toBe(`curl -G "${URL}" \\\n  --data-urlencode "api_key=${KEY}"`);
    expect(snippets.nodejs).toContain(`params: {\n    'api_key': '${KEY}'\n  }`);
    expect(snippets.python).toContain(`params = {\n    "api_key": "${KEY}"\n}`);
    expect(snippets.python).toContain('requests.get(url, params=params)');
    expect(snippets.go).toContain(`url := "${URL}"`);
    expect(snippets.go).toContain(`query.Set("api_key", "${KEY}")`);
    expect(snippets.go).toContain('req.URL.RawQuery = query.Encode()');
    expect(snippets.go).not.toContain('req.Header.Add');
    for (const snippet of Object.values(snippets)) {
      expect(snippet).not.toContain('Authorization');
    }
  });

  it('URL-encodes a query parameter name with reserved characters', () => {
    const snippets = generateAuthCodeSnippets(KEY, HOST, { queryString: { name: 'api&key+id' } });

    // curl --data-urlencode encodes only the value, so the name has to arrive encoded.
    expect(snippets.curl).toContain(`--data-urlencode "api%26key%2Bid=${KEY}"`);
    // url.Values.Encode() encodes the name and the value when the Go program runs.
    expect(snippets.go).toContain(`query.Set("api&key+id", "${KEY}")`);
  });

  it('escapes quotes and backslashes from the AuthPolicy in every language', () => {
    const snippets = generateAuthCodeSnippets(KEY, HOST, {
      authorizationHeader: { prefix: String.raw`A"B'C\D` },
    });

    expect(snippets.curl).toContain(String.raw`-H 'Authorization: A"B'\''C\D YOUR_API_KEY'`);
    expect(snippets.nodejs).toContain(String.raw`'Authorization': 'A"B\'C\\D YOUR_API_KEY'`);
    expect(snippets.python).toContain(String.raw`"Authorization": "A\"B'C\\D YOUR_API_KEY"`);
    expect(snippets.go).toContain(
      String.raw`req.Header.Add("Authorization", "A\"B'C\\D YOUR_API_KEY")`,
    );
  });

  it('escapes line breaks so the string literals stay on one line', () => {
    const snippets = generateAuthCodeSnippets(KEY, HOST, { queryString: { name: 'api\r\nkey' } });

    expect(snippets.nodejs).toContain(String.raw`'api\r\nkey': 'YOUR_API_KEY'`);
    expect(snippets.python).toContain(String.raw`"api\r\nkey": "YOUR_API_KEY"`);
    expect(snippets.go).toContain(String.raw`query.Set("api\r\nkey", "YOUR_API_KEY")`);
  });

  it('keeps a __proto__ name as a property in the Node.js snippet', () => {
    const query = generateAuthCodeSnippets(KEY, HOST, { queryString: { name: '__proto__' } });
    const header = generateAuthCodeSnippets(KEY, HOST, { customHeader: { name: '__proto__' } });

    expect(query.nodejs).toContain(`params: {\n    ['__proto__']: '${KEY}'\n  }`);
    expect(header.nodejs).toContain(`headers: {\n    ['__proto__']: '${KEY}'\n  }`);
  });

  it('renders a cookie instead of a header', () => {
    const snippets = generateAuthCodeSnippets(KEY, HOST, { cookie: { name: 'session' } });

    expect(snippets.curl).toContain(`--cookie "session=${KEY}"`);
    expect(snippets.nodejs).toContain(`'Cookie': 'session=${KEY}'`);
    expect(snippets.python).toContain(`cookies = {\n    "session": "${KEY}"\n}`);
    expect(snippets.python).toContain('requests.get(url, cookies=cookies)');
    expect(snippets.go).toContain(`req.AddCookie(&http.Cookie{Name: "session", Value: "${KEY}"})`);
    for (const snippet of Object.values(snippets)) {
      expect(snippet).not.toContain('Authorization');
    }
  });

  it('always targets the API hostname', () => {
    for (const snippet of allSnippets({ cookie: { name: 'session' } })) {
      expect(snippet).toContain(URL);
    }
  });
});
