import { defineConfig } from 'wxt';

// The manifest key fixes the extension ID (cadeejlfleghgclangpapabenpcbhkhb), which the
// Mac's native messaging host allows as its only caller. It is a public key, not a secret.
export default defineConfig({
  manifest: {
    name: 'MacPilot',
    description: 'Control YouTube Music and Chrome tabs on this Mac from your phone with MacPilot.',
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAx2HE6+sHXPSHeH2jGxKIEkpFUAo9XIsLK281hFKCQeAOBxG9pfqOBR/Q54U05nfvhzSU5VgadVrMuvglNCnI+f5qE0IUdTCHyBvPu9MgKxGfJPq25Hp2ETTEofLnNaYYB7URQMNRlnDYdhsHwLs2CWJj8zcNWBcuvu+FKiiX/8PoNxH3T0jqaIW2RWFnOJhCpE6JfN+NH2xAZaqAZlt7XL+V643onDzao4mzcUFI6F5H1VYyTrfDduv87DP+oSuBgxAYxWejn/IhMAYXLR1rGy0MRnPO0cHyL8iyvlbW1IhbAa4cKagTj4/w43L9bm7u+uDOPTpuFwNz6cK/qHo3UwIDAQAB', // gitleaks:allow public key (fixes the extension ID), not a secret
    minimum_chrome_version: '116',
    permissions: ['nativeMessaging', 'tabs', 'alarms', 'scripting'],
    host_permissions: ['https://music.youtube.com/*'],
    action: { default_title: 'MacPilot' },
  },
});
