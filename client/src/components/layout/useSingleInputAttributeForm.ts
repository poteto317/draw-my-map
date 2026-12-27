"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type RefObject,
} from "react";

type UseSingleInputAttributeFormInput<Reason extends string> = {
  // 対象のノード。未選択のときは null
  nodeId: number | null;
  // 文書の世代（useNodes の documentRevision）
  documentRevision: number;
  onAdd: (nodeId: number, input: string) => { ok: true } | { ok: false; reason: Reason | "empty" };
  onRemove: (nodeId: number, value: string) => boolean;
  formatFailure: (reason: Reason) => string;
};

type UseSingleInputAttributeFormResult = {
  inputRef: RefObject<HTMLInputElement | null>;
  input: string;
  error: string | null;
  handleInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleRemove: (value: string) => void;
};

// 1 つの入力欄で値を足す節（タグ・リンク）の、下書き・エラーの文言・フォーカスの規則。
// documentRevision（Undo / Redo・JSON 読み込み・マップの切り替えで増える）では部品を作り直さず、描画中に前回の世代と
// 比べて下書きとエラーだけを消す（L-588）。作り直すと、節の中にあったフォーカスが body へ落ち、続けて押した
// Delete などのキーがマップの操作になる（L-155）
export function useSingleInputAttributeForm<Reason extends string>({
  nodeId,
  documentRevision,
  onAdd,
  onRemove,
  formatFailure,
}: UseSingleInputAttributeFormInput<Reason>): UseSingleInputAttributeFormResult {
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [seenRevision, setSeenRevision] = useState(documentRevision);

  // 文書が入れ替わったら、古い下書きとエラーを新しい文書へ残さない（レンダー中に調整し、effect 内の同期 setState を避ける）
  if (documentRevision !== seenRevision) {
    setSeenRevision(documentRevision);
    setInput("");
    setError(null);
  }

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    setInput(event.target.value);
    setError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (nodeId === null || input.trim() === "") return;
    const outcome = onAdd(nodeId, input);
    if (outcome.ok) {
      setInput("");
      setError(null);
      inputRef.current?.focus();
      return;
    }
    if (outcome.reason !== "empty") setError(formatFailure(outcome.reason));
  };

  // 押した削除ボタンは消えるので、フォーカスを常に有効な入力欄へ移す（L-155）
  const handleRemove = (value: string) => {
    if (nodeId === null) return;
    if (onRemove(nodeId, value)) setError(null);
    inputRef.current?.focus();
  };

  return { inputRef, input, error, handleInputChange, handleSubmit, handleRemove };
}
