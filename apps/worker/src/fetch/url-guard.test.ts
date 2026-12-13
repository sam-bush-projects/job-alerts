import { describe, expect, it } from 'vitest';
import { checkAddresses, isPrivateAddress, type ResolvedAddress } from './url-guard.ts';

describe('page-fetching', () => {
  it.each([
    '104.20.23.154',
    '8.8.8.8',
    '172.15.255.255',
    '172.32.0.1',
    '100.128.0.1',
    '2606:4700:10::6814:179a',
  ])('AC-32: the public address %s is allowed', (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });

  it.each([
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.0.1',
    '::',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:169.254.169.254',
    '::ffff:8.8.8.8',
    '64:ff9b::a9fe:a9fe',
    'not-an-address',
  ])('AC-21, AC-26: the non-public address %s is refused', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it('AC-32: a host name that resolves to public IPv4 and IPv6 addresses passes the check', async () => {
    const addresses: ResolvedAddress[] = [
      { address: '104.20.23.154', family: 4 },
      { address: '2606:4700:10::6814:179a', family: 6 },
    ];
    expect(
      await checkAddresses(new URL('https://example.com/'), false, async () => addresses),
    ).toBeUndefined();
  });
});
