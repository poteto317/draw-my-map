import { EXCHANGE_MAX_FILE_BYTES } from "@/domain/exchange/exchangeLimits";
import { ExchangeFileReadError } from "@/services/exchange/readExchangeFileText";

export async function readExchangeFileBytes(file: File): Promise<ArrayBuffer> {
  if (file.size > EXCHANGE_MAX_FILE_BYTES) {
    throw new ExchangeFileReadError("file-too-large");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (!(result instanceof ArrayBuffer)) {
        reject(new ExchangeFileReadError("read-failed"));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new ExchangeFileReadError("read-failed"));
    reader.readAsArrayBuffer(file);
  });
}
