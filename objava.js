/* Slanje izgrađene verzije na GitHub Releases, datoteku po datoteku.
   (electron-builder 26 je istu objavu pokušavao stvoriti dvaput i prekinuo se prije latest.yml,
   pa aplikacija nije mogla pronaći ažuriranje.)
   Objava se korisnicima pokaže tek kad su sve datoteke gore. Smije se pokrenuti ponovno:
   šalje samo ono što nedostaje. Token čita iz varijable GH_TOKEN i nigdje ga ne ispisuje. */
const fs = require('fs'), path = require('path'), https = require('https'), crypto = require('crypto');
const pkg = require('./package.json');
const { owner, repo } = pkg.build.publish[0];
const token = (process.env.GH_TOKEN || '').trim();
const version = pkg.version, tag = 'v' + version;
const dist = path.join(__dirname, 'dist');
const local = path.join(dist, pkg.build.productName + ' Setup ' + version + '.exe');
const exeName = pkg.name + '-setup-' + version + '.exe';
// Ista instalacija pod nazivom bez broja verzije: zato poveznica
// https://github.com/tvitkovic/pricAjmo/releases/latest/download/pricAjmo-setup.exe uvijek vodi na zadnju verziju
const stableName = 'pricAjmo-setup.exe';
const notes = 'Windows: download **' + stableName + '** below and run it. The app language (Croatian / English) can be changed with the HR/EN button at the top or in the menu **Jezik / Language**.\n\n'
  + 'Windows: preuzmi **' + stableName + '** ispod i pokreni ga. Jezik se mijenja gumbom HR/EN na vrhu ili u izborniku **Jezik / Language**.';

function request(method, host, urlPath, body, type) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const headers = { accept: 'application/vnd.github+json', 'user-agent': pkg.name, authorization: 'token ' + token };
    if (data) { headers['content-type'] = type || 'application/json'; headers['content-length'] = data.length; }
    const req = https.request({ protocol: 'https:', method, hostname: host, path: urlPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('error', reject);
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(text ? JSON.parse(text) : null);
        const err = new Error('GitHub je odgovorio ' + res.statusCode + ': ' + text.slice(0, 300));
        err.status = res.statusCode; reject(err);
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}
const api = (method, p, body) => request(method, 'api.github.com', '/repos/' + owner + '/' + repo + p, body);
const hash = (buf, alg, enc) => crypto.createHash(alg).update(buf).digest(enc);

async function main() {
  if (!token) throw new Error('Nedostaje GitHub token.');
  if (!fs.existsSync(local)) throw new Error('Nema instalacije ' + path.basename(local) + ' u mapi dist.');
  const exe = fs.readFileSync(local), blockmap = fs.readFileSync(local + '.blockmap');
  const sha512 = hash(exe, 'sha512', 'base64');
  const yml = Buffer.from(['version: ' + version, 'files:', '  - url: ' + exeName, '    sha512: ' + sha512, '    size: ' + exe.length,
    'path: ' + exeName, 'sha512: ' + sha512, "releaseDate: '" + fs.statSync(local).mtime.toISOString() + "'", ''].join('\n'));
  fs.writeFileSync(path.join(dist, 'latest.yml'), yml);
  // latest.yml ide zadnji: aplikacija ga traži tek kad je instalacija već gore
  const files = [
    { name: exeName, data: exe, type: 'application/octet-stream' },
    { name: exeName + '.blockmap', data: blockmap, type: 'application/octet-stream' },
    { name: stableName, data: exe, type: 'application/octet-stream' },
    { name: 'latest.yml', data: yml, type: 'text/yaml' }
  ];

  let release = (await api('GET', '/releases?per_page=100')).find((r) => r.tag_name === tag);
  if (!release) {
    console.log('Stvaram objavu ' + tag + ' ...');
    release = await api('POST', '/releases', { tag_name: tag, target_commitish: 'main', name: version, body: notes, draft: true, prerelease: false });
  }
  for (const f of files) {
    let done = false;
    for (let attempt = 1; !done; attempt++) {
      const assets = await api('GET', '/releases/' + release.id + '/assets?per_page=100');
      const old = assets.find((a) => a.name === f.name);
      const same = old && old.state === 'uploaded' && old.size === f.data.length && (!old.digest || old.digest === 'sha256:' + hash(f.data, 'sha256', 'hex'));
      if (same) { console.log('  u redu:  ' + f.name); done = true; continue; }
      if (attempt > 4) throw new Error('Datoteka ' + f.name + ' nije ispravno poslana.');
      if (old) {
        if (f.data === exe && !release.draft && old.state === 'uploaded') throw new Error('Na GitHubu je već objavljena drukčija instalacija ' + version + '. Objavi novu verziju (4-Objavi-novu-verziju.bat).');
        await api('DELETE', '/releases/assets/' + old.id);
      }
      console.log('  saljem:  ' + f.name + ' (' + (f.data.length / 1048576).toFixed(1) + ' MB)');
      try {
        await request('POST', 'uploads.github.com', '/repos/' + owner + '/' + repo + '/releases/' + release.id + '/assets?name=' + encodeURIComponent(f.name), f.data, f.type);
      } catch (e) {
        if ([401, 403, 404].includes(e.status) || attempt > 3) throw e;
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
  }
  if (release.draft) await api('PATCH', '/releases/' + release.id, { draft: false, prerelease: false, make_latest: 'true' });
  console.log('\nVerzija ' + version + ' je objavljena i potpuna.');
}
main().catch((e) => {
  console.error('\nOBJAVA NIJE USPJELA: ' + e.message);
  if (e.status === 401) console.error('Token nije ispravan ili je istekao.');
  if (e.status === 403 || e.status === 404) console.error('Token nema ovlast "repo".');
  process.exit(1);
});
