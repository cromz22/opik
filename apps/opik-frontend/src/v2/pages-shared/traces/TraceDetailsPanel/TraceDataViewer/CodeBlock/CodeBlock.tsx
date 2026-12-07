import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  useSyntaxHighlighterMode,
  useSyntaxHighlighterCode,
  useSyntaxHighlighterOptions,
} from "@/shared/SyntaxHighlighter/hooks/useSyntaxHighlighterHooks";
import { MODE_TYPE } from "@/shared/SyntaxHighlighter/constants";
import { PrettifyConfig } from "@/shared/SyntaxHighlighter/types";
import { QuickFilterCodeConfig } from "@/shared/SyntaxHighlighter/quickFilterExtension";
import {
  QuickFilterSection,
  useQuickAttributeFilter,
} from "@/shared/filter-chips/QuickAttributeFilterContext";
import { hasModelFields } from "@/shared/SyntaxHighlighter/tokenColors/fieldRanges";
import { modelSequence } from "@/shared/SyntaxHighlighter/tokenColors/tokenSequence";
import {
  loadTokenizer,
  supportsInkling,
} from "@/shared/SyntaxHighlighter/tokenColors/tokenizer";
import CodeBlockModeSelect from "./CodeBlockModeSelect";
import CodeBlockSearch from "./CodeBlockSearch";
import CodeBlockCopy from "./CodeBlockCopy";
import CodeBlockBody from "./CodeBlockBody";

type CodeBlockProps = {
  title: React.ReactNode;
  data: object;
  tokenModel?: string;
  spanMetadata?: object;
  tokenPayload?: object;
  prettifyConfig?: PrettifyConfig;
  preserveKey?: string;
  search?: string;
  withSearch?: boolean;
  defaultOpen?: boolean;
  /** Controlled open state. Omit to let the block own it. */
  open?: boolean;
  disabled?: boolean;
  className?: string;
  quickFilterSection?: QuickFilterSection;
  /** Notified when the user toggles the section. Never called on mount. */
  onOpenChange?: (open: boolean) => void;
  testId?: string;
};

const CodeBlock: React.FC<CodeBlockProps> = ({
  title,
  data,
  tokenModel,
  spanMetadata,
  tokenPayload,
  prettifyConfig,
  preserveKey,
  search,
  withSearch,
  defaultOpen = true,
  open,
  disabled,
  className,
  quickFilterSection,
  onOpenChange,
  testId,
}) => {
  const [uncontrolledIsOpen, setUncontrolledIsOpen] = useState(defaultOpen);
  const isOpen = open ?? uncontrolledIsOpen;
  const [localSearch, setLocalSearch] = useState("");

  const api = useQuickAttributeFilter();
  // Per-attribute "filter by this" affordance, scoped to this section. Only
  // wired when a quick-filter provider is present (i.e. the Logs page).
  const quickFilter = useMemo<QuickFilterCodeConfig | undefined>(() => {
    if (!quickFilterSection || !api) return undefined;
    return {
      canFilter: (path) => api.canFilter(quickFilterSection, path),
      onFilter: (path, value) => api.filter(quickFilterSection, path, value),
      hint: api.hint,
    };
  }, [api, quickFilterSection]);

  const allowPlain = tokenModel !== undefined;
  const { mode, setMode } = useSyntaxHighlighterMode(
    prettifyConfig,
    preserveKey,
    allowPlain,
  );
  const savedCode = useSyntaxHighlighterCode(
    data,
    mode,
    prettifyConfig,
    tokenPayload,
  );
  const options = useSyntaxHighlighterOptions(
    prettifyConfig,
    savedCode.canBePrettified,
    allowPlain,
  );

  const [colorTokens, setColorTokens] = useState(false);
  const hasFields = useMemo(
    () => tokenModel !== undefined && hasModelFields(tokenPayload),
    [tokenPayload, tokenModel],
  );
  const supported = supportsInkling(tokenModel);
  const isPlain = savedCode.mode === MODE_TYPE.plain;
  const needTokenizer =
    supported &&
    isOpen &&
    (isPlain ||
      (colorTokens && hasFields && savedCode.mode !== MODE_TYPE.pretty));
  const [tokenizer, setTokenizer] =
    useState<Awaited<ReturnType<typeof loadTokenizer>>>();
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (!needTokenizer || tokenizer) return;
    let active = true;
    setLoadError(false);
    loadTokenizer()
      .then((value) => {
        if (active) setTokenizer(value);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [needTokenizer, tokenizer]);

  const fieldType = prettifyConfig?.fieldType;
  const rendering = useMemo(() => {
    if (!isPlain || !fieldType) return;
    if (!supported)
      return {
        note: "Showing saved content. Tokenizer unavailable for this model.",
      };
    if (!tokenizer)
      return {
        note: loadError
          ? "Could not load the local tokenizer. Showing saved content."
          : "Loading token sequence…",
      };
    return modelSequence(spanMetadata, tokenPayload, fieldType, tokenizer);
  }, [
    isPlain,
    supported,
    tokenizer,
    loadError,
    spanMetadata,
    tokenPayload,
    fieldType,
  ]);
  const loadingSequence = isPlain && supported && !tokenizer && !loadError;
  const sequence = rendering?.sequence;
  const code = useMemo(
    () =>
      sequence
        ? { ...savedCode, message: sequence.message, sequence }
        : savedCode,
    [savedCode, sequence],
  );
  const showTokenControl = isPlain
    ? Boolean(sequence)
    : hasFields && code.mode !== MODE_TYPE.pretty;

  const effectiveSearch = localSearch || search;

  const handleToggle = () => {
    if (disabled) return;
    const nextIsOpen = !isOpen;
    // Only when this block owns the state, so no shadow copy can drift.
    if (open === undefined) setUncontrolledIsOpen(nextIsOpen);
    onOpenChange?.(nextIsOpen);
  };

  return (
    <div
      data-testid={testId}
      className={cn(
        "overflow-hidden rounded-md border border-border bg-soft-background",
        isOpen && "pb-2",
        className,
      )}
    >
      <div
        className={cn(
          "flex h-8 items-center border-b px-2",
          isOpen ? "border-border" : "border-transparent",
        )}
      >
        <button
          type="button"
          aria-expanded={isOpen}
          aria-disabled={disabled ? true : undefined}
          onClick={handleToggle}
          className={cn(
            "flex h-full min-w-0 flex-1 items-center gap-1 text-left",
            disabled
              ? "cursor-not-allowed opacity-60"
              : "cursor-pointer hover:opacity-80",
          )}
        >
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-light-slate transition-transform duration-200",
              !isOpen && "-rotate-90",
            )}
          />
          <span className="comet-body-xs-accented truncate text-muted-slate">
            {title}
          </span>
        </button>
        <div className="relative flex shrink-0 items-center gap-2">
          {showTokenControl && (
            <label
              className="comet-body-xs flex items-center gap-1"
              title={
                supported
                  ? undefined
                  : `Tokenizer unavailable for ${tokenModel || "this model"}.`
              }
            >
              <input
                type="checkbox"
                aria-label={`Color tokens in ${prettifyConfig?.fieldType}`}
                checked={colorTokens && supported}
                disabled={!supported}
                onChange={(event) => setColorTokens(event.target.checked)}
              />
              Color tokens
            </label>
          )}
          <CodeBlockModeSelect
            value={code.mode}
            options={options}
            onChange={(value) => setMode(value as MODE_TYPE)}
          />
          {withSearch && (
            <CodeBlockSearch
              searchValue={localSearch}
              onSearch={setLocalSearch}
            />
          )}
          {!loadingSequence && <CodeBlockCopy text={code.message} />}
        </div>
      </div>
      <div className={cn("pt-2", !isOpen && "hidden")}>
        {(rendering?.note || (!isPlain && needTokenizer && loadError)) && (
          <p role="status" className="comet-body-xs px-2">
            {rendering?.note || "Could not load the local tokenizer."}
          </p>
        )}
        {!loadingSequence && (
          <CodeBlockBody
            tokenizer={
              showTokenControl && supported && colorTokens && isOpen
                ? tokenizer
                : undefined
            }
            tokenPayload={tokenPayload}
            code={code}
            searchValue={effectiveSearch}
            quickFilter={quickFilter}
          />
        )}
      </div>
    </div>
  );
};

export default CodeBlock;
