/** @jest-environment jsdom */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useSttAvailability } from "@/hooks/useSttAvailability";

function mockFetch(available: boolean): jest.MockedFunction<typeof fetch> {
  return jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ available }),
  }) as jest.MockedFunction<typeof fetch>;
}

describe("useSttAvailability", () => {
  it("マウント時に STT 状態を取得する", async () => {
    const fetchImpl = mockFetch(true);
    const { result } = renderHook(() => useSttAvailability(fetchImpl));
    await waitFor(() => {
      expect(result.current.sttAvailable).toBe(true);
    });
    expect(fetchImpl).toHaveBeenCalledWith("/api/stt/status", { method: "GET", signal: undefined });
  });

  it("refreshSttAvailability で最新状態を返す", async () => {
    const fetchImpl = mockFetch(false);
    const { result } = renderHook(() => useSttAvailability(fetchImpl));
    await waitFor(() => {
      expect(fetchImpl).toHaveBeenCalled();
    });
    fetchImpl.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ available: true }),
    } as Response);
    let refreshed = false;
    await act(async () => {
      refreshed = await result.current.refreshSttAvailability();
    });
    expect(refreshed).toBe(true);
    await waitFor(() => {
      expect(result.current.sttAvailable).toBe(true);
    });
  });
});