# Security Policy

## ⚠️ Important Security Notice

**Flash Browser is built on Electron 11.5.0, which reached end-of-support in August 2021.**

This application should **ONLY** be used in isolated, sandboxed environments such as virtual machines. Do not use this application for accessing sensitive data, important accounts, or production systems.

## Known Security Limitations

### 1. End-of-Life Software

- **Electron 11.5.0** (end-of-support: August 31, 2021; the newest Electron that can still load PPAPI plugins) - No security patches available
- **Adobe Flash Player** (EOL: January 12, 2021) - No longer supported by Adobe
- **Node.js 12.18.3** - Bundled with Electron 11, also reached EOL

### 2. Required Security-Reducing Flags

To support PPAPI Flash Player plugins, the following security flags are **required** and cannot be disabled:

| Flag | Risk | Reason Required |
|------|------|-----------------|
| `no-sandbox` | Disables process isolation | Required for PPAPI plugin loading; added on every platform |
| `disable-site-isolation-trials` | Reduces cross-site isolation | Required for Flash plugin content access |
| `ignore-certificate-errors` | Accepts invalid SSL certificates | Many Flash game sites use expired/self-signed certificates |
| `allow-insecure-localhost` | Permits insecure local connections | Required for local Flash development |
| `nodeIntegration: true` | Enables Node.js in renderer | Required for electron-navigation and Flash plugin management |
| `contextIsolation: false` | Disables context isolation | Required for remote module and Flash plugin communication |
| `enableRemoteModule: true` | Allows renderer access to main process | Required for navigation system and Flash features |

### 3. Dependency Vulnerabilities

As of the last update, the following known vulnerabilities exist:

#### electron-navigation (v6.6.6)
- **Status:** Abandoned package (last published August 2021; 6.6.6 is the newest release)
- **Vulnerabilities:** depends on `url-regex`, which has a known regular-expression denial of service and no fixed release
- **Impact:** Core navigation system, cannot be removed without complete rewrite
- **Mitigation:** Used in controlled environment only

#### @cliqz/adblocker-electron (v1.27.3, pinned to the exact version)
- **Peer Dependency Mismatch:** declares `electron >11` (12 or newer). The range is overridden in `package.json`, so the project installs without `--legacy-peer-deps`
- **Why not newer:** 1.27.4+ and its successor `@ghostery/adblocker-electron` use `node:`-prefixed imports, which Electron 11's bundled Node.js 12 cannot load
- **How it is used:** off by default and switched on by the user in the settings. On the first start with blocking enabled the filter lists are downloaded and cached in `userData/adblock-engine.bin`; afterwards the cached lists are loaded without network access and refreshed in the background once a day
- **Mitigation:** Can be switched off again at any time

#### Additional Dependencies
- Total reported by `npm audit` on 2026-12-19: 19 (14 moderate, 5 high, 0 critical). The number changes as advisories are published or withdrawn
- These are primarily Electron 11 itself, the install/build tooling, and transitive dependencies with no fixes available for Electron 11

## Security Improvements Implemented

Despite the constraints of Electron 11 being end-of-support, the following security hardening measures have been implemented:

### Code-Level Protections

1. **URL Validation**
   - A command line argument is only accepted as a SWF path or URL, and reaches the browser UI as a validated URL
   - URL sanitization before setting favorites/homepage, in the browser UI and again in the main process
   - Only `http:`, `https:` and `file:` addresses can be opened from the address bar; the address is serialized before it is handed to the tab

2. **Content Security Policy**
   - Pages that send no CSP of their own get a fallback policy that keeps them to web sources (`http:`, `https:`, `data:`, `blob:`); pages that send their own CSP are left untouched
   - Scripts are **not** restricted: legacy Flash portals depend on inline scripts and `eval`, so the fallback policy allows both from any http(s) origin
   - This is defense in depth only. Chromium already refuses non-web sources such as local files from web pages, so in practice the fallback policy blocks nothing on its own. Do not rely on it to contain a malicious site

3. **Error Handling**
   - Error handling around the window-control and find-in-page calls into the main process
   - IPC communication error handling
   - Plugin loading failure detection

4. **Input Sanitization**
   - URL input validation in navigation bar
   - Protocol checking (http/https/file only)
   - Empty input rejection

### Configuration Hardening

- Node.js engine version constraints (`>=22.12.0 <26.1.0`, see `.nvmrc`)
- Documented security trade-offs in code comments
- Error logging for security-related failures

## Risk Assessment

### High Risk Scenarios

❌ **DO NOT USE FOR:**
- Banking or financial services
- Sensitive personal data
- Production environments
- Public-facing systems
- Systems with access to important data

### Acceptable Use Cases

✅ **Appropriate for:**
- Running legacy Flash games in isolated VMs
- Flash content preservation and archival
- Educational purposes in sandboxed environments
- Testing and development of Flash content

## Recommended Security Practices

### 1. Virtual Machine Isolation

**Required setup:**
```
- Run FlashBrowser inside a dedicated VM
- Use snapshots before each session
- No shared folders with host system
- No access to sensitive files/networks
- Isolated network segment if possible
```

### 2. Network Isolation

- Use firewall rules to restrict outbound connections
- Consider VPN or proxy for Flash game sites
- Monitor network traffic for suspicious activity
- Block access to internal networks/resources

### 3. Data Protection

- Never enter passwords or sensitive information
- Do not access email, cloud storage, or authenticated services
- Clear cache regularly (Ctrl+Shift+F10)
- Do not download files to important directories

### 4. System Monitoring

- Monitor system resource usage for abnormal behavior
- Check running processes regularly
- Review logs for suspicious activity
- Keep VM snapshots for easy rollback

## Vulnerability Disclosure

If you discover a security vulnerability in FlashBrowser, please report it by:

1. **Opening an issue** on the GitHub repository
2. **Tagging as** `security` and `vulnerability`
3. **Providing details:**
   - Steps to reproduce
   - Potential impact
   - Affected versions
   - Suggested mitigations (if any)

**Please do not** publicly disclose exploit code or detailed attack techniques without giving maintainers time to respond (reasonable disclosure period: 90 days).

## CVE References

### Electron 11.x Known CVEs

The following Common Vulnerabilities and Exposures (CVEs) affect Electron 11.x and have no available patches:

- Various remote code execution vulnerabilities
- Cross-site scripting (XSS) vulnerabilities in webviews
- Privilege escalation issues
- Information disclosure vulnerabilities

For a complete list of Electron 11 CVEs, see:
- [Electron Security Advisories](https://github.com/electron/electron/security/advisories)
- `npm audit --registry=https://registry.npmjs.org`, which lists the advisories that affect the installed version (some npm mirrors do not implement the audit endpoint)

### Flash Player Known CVEs

Adobe Flash Player has thousands of known CVEs dating back decades. Notable recent CVEs before EOL include:
- CVE-2020-9746 (RCE)
- CVE-2020-9633 (RCE)
- CVE-2020-9632 (Information Disclosure)

## Security Architecture Decisions

### Why Stay on Electron 11?

**Q:** Why not upgrade to the latest Electron?

**A:** Pepper Flash / PPAPI plugin support (required for Flash Player) was removed in Electron 12, because Chromium 89 dropped Flash. Electron 11 (Chromium 87) is the newest version that can still load the plugin. Upgrading to Electron 12+ would break Flash functionality entirely.

### Why Not Use Ruffle?

**Q:** Why not migrate to Ruffle (WebAssembly Flash emulator)?

**A:** Ruffle is an excellent alternative for many use cases, but it:
- Has incomplete Flash API coverage
- May not support all legacy Flash content
- Requires significant code refactoring
- Is a different approach than native PPAPI plugins

Users who don't need native Flash plugin support should consider using Ruffle instead.

### Future Migration Path

When Flash support is no longer required, the recommended migration path is:

1. **Upgrade to Electron LTS** (latest supported version)
2. **Enable modern security features:**
   - `contextIsolation: true`
   - `nodeIntegration: false`
   - Remove `enableRemoteModule`
   - Enable sandbox mode
   - Enable site isolation
3. **Replace electron-navigation** with modern alternatives
4. **Remove Flash-specific code** and dependencies
5. **Implement Content Security Policy** fully
6. **Add security-focused preload scripts**

## Additional Resources

- [Electron Security Best Practices](https://www.electronjs.org/docs/latest/tutorial/security)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [NIST Cybersecurity Framework](https://www.nist.gov/cyberframework)
- [Flash Player EOL Information](https://www.adobe.com/products/flashplayer/end-of-life.html)

## Contact

For security-related questions or concerns, please open an issue on the GitHub repository with the `security` label.

---

**Last Updated:** December 2026
**Electron Version:** 11.5.0 (end-of-support)
**Flash Player Versions:** Windows 34.0.0.330, Linux 32.0.0.465, macOS 32.0.0.303 (all EOL). At startup `flashversion.js` reads the version from the installed plugin file; these are the fallback values for the plugins that ship with Flash Browser.
