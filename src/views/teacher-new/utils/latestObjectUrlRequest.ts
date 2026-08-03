export interface ObjectUrlRequestTicket {
    readonly generation: number;
    readonly signal: AbortSignal;
}

export interface LatestObjectUrlRequest {
    begin: () => ObjectUrlRequestTicket;
    invalidate: () => void;
    isCurrent: (ticket: ObjectUrlRequestTicket) => boolean;
    publish: (
        ticket: ObjectUrlRequestTicket,
        objectUrl: string,
        setUrl: (objectUrl: string) => void,
    ) => boolean;
    finish: (ticket: ObjectUrlRequestTicket) => boolean;
}

/**
 * Scope changes (term/class) must invalidate the old request before React
 * schedules the state update. Waiting for an effect leaves a small window in
 * which a late promise can still publish the previous class's export URL.
 */
export const commitExportScopeChange = <T>(
    nextValue: T,
    invalidateExports: () => void,
    commitValue: (value: T) => void,
): void => {
    invalidateExports();
    commitValue(nextValue);
};

/**
 * Owns one imperative file-export request. Starting or invalidating a request
 * aborts its predecessor, while the generation check also covers APIs that
 * resolve after an abort. Any stale Object URL is revoked immediately.
 */
export const createLatestObjectUrlRequest = (): LatestObjectUrlRequest => {
    let generation = 0;
    let controller: AbortController | null = null;

    const isCurrent = (ticket: ObjectUrlRequestTicket) => (
        ticket.generation === generation
        && ticket.signal === controller?.signal
        && !ticket.signal.aborted
    );

    return {
        begin: () => {
            controller?.abort();
            controller = new AbortController();
            generation += 1;
            return { generation, signal: controller.signal };
        },
        invalidate: () => {
            generation += 1;
            controller?.abort();
            controller = null;
        },
        isCurrent,
        publish: (ticket, objectUrl, setUrl) => {
            if (!isCurrent(ticket)) {
                URL.revokeObjectURL(objectUrl);
                return false;
            }
            setUrl(objectUrl);
            return true;
        },
        finish: (ticket) => {
            if (!isCurrent(ticket)) return false;
            controller = null;
            return true;
        },
    };
};
