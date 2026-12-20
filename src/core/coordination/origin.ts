import type { Request } from './requests';

/** Classification only. Caller, holder and receiver proof remain independent. */
export type RequestOrigin = 'agent' | 'composer' | 'remote';

export type ClassifiedRequest = NonNullable<ReturnType<typeof classify>>;

export function classifyRequest(request: Request): ClassifiedRequest | undefined {
  return classify(request, request.origin);
}

/** The codec preserves absent metadata for legacy readers. */
export function validOrigin(request: Request, source: unknown): source is RequestOrigin {
  return (
    (source === 'agent' || source === 'composer' || source === 'remote') &&
    classify(request, source) !== undefined
  );
}

function classify(request: Request, source: unknown) {
  switch (request.kind) {
    case 'open': {
      if (request.via === 'remote') {
        if (source !== undefined && !holderNamed(request.remote)) return undefined;
        return decide(request, source, 'remote', 'owned', 'remote-open');
      }
      if (source !== undefined && (request.via !== undefined || request.remote !== undefined))
        return undefined;
      if (request.prompt !== undefined)
        return decide(
          { ...request, prompt: request.prompt },
          source,
          'agent',
          'host',
          'agent-spawn'
        );
      return decide(request, source, 'composer', 'host', 'composer-open');
    }
    case 'send': {
      // A legacy send can name a holder without opting into Remote admission.
      if (source === 'remote') {
        if (request.via !== undefined || !holderNamed(request.remote)) return undefined;
        return decide(request, source, 'remote', 'owned', 'remote-send');
      }
      if (source !== undefined && request.remote !== undefined) return undefined;
      if (request.via === 'verb') return decide(request, source, 'agent', 'host', 'agent-send');
      if (source !== undefined && request.via !== undefined) return undefined;
      return decide(request, source, 'composer', 'owned', 'composer-send');
    }
    case 'answer':
      return decide(request, source, 'agent', 'host', 'agent-answer');
    case 'interrupt':
      return decide(request, source, 'remote', 'owned', 'remote-interrupt');
    case 'deny':
      return decide(request, source, 'remote', 'owned', 'remote-deny');
    case 'personAnswer':
      return decide(request, source, 'remote', 'owned', 'remote-answer');
    case 'remoteStartFilesV1':
      return decide(request, source, 'remote', 'owned', 'remote-start-files');
    case 'incomingEvidenceV1':
      return decide(request, source, undefined, 'owned', 'evidence');
    case 'fetchFile':
      return decide(request, source, undefined, 'host', 'fetch');
    case 'models':
      return decide(request, source, undefined, 'host', 'models');
    case 'rename':
      return decide(request, source, undefined, 'host', 'rename');
    case 'warm':
      return decide(request, source, undefined, 'host', 'warm');
    case 'close':
      return decide(request, source, undefined, 'owned', 'close');
    case 'attach':
      return decide(request, source, undefined, 'host', 'attach');
    default:
      request satisfies never;
      return { owner: 'owned', policy: 'unknown', request } as const;
  }
}

type Owner = 'host' | 'owned';

function decide<R extends Request, O extends Owner, P extends string>(
  request: R,
  source: unknown,
  expected: RequestOrigin | undefined,
  owner: O,
  policy: P
) {
  if (source !== undefined && source !== expected) return undefined;
  // Only open and send have multiple origins. Fixed kinds keep their wire shape.
  const normalized =
    request.kind === 'open' || request.kind === 'send' ? { ...request, origin: expected } : request;
  return { owner, policy, request: normalized };
}

function holderNamed(remote: string | undefined): boolean {
  return typeof remote === 'string' && remote.length > 0;
}
