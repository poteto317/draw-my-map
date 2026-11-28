export function mockSttFetch(available = false): typeof fetch {
  return jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ available }),
  }) as unknown as typeof fetch;
}