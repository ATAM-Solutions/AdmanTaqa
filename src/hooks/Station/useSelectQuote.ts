import { useMutation, useQueryClient } from "@tanstack/react-query";
import { selectStationRequestQuote } from "@/api/services/stationService";
import { isQuoteVersionConflict } from "@/pages/Station/quoteVersion";

export default function useSelectQuote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      requestId,
      providerQuoteId,
      expectedVersion,
    }: {
      requestId: number | string;
      providerQuoteId: number;
      expectedVersion?: number;
    }) => selectStationRequestQuote(requestId, { providerQuoteId, ...(expectedVersion ? { expectedVersion } : {}) }),
    // the quotation changed under the station: reload the current quotation and payment terms (never auto-accept)
    onError: (e, { requestId }) => {
      if (isQuoteVersionConflict(e)) queryClient.invalidateQueries({ queryKey: ["station-request", requestId] });
    },
    onSuccess: (_, { requestId }) => {
      queryClient.invalidateQueries({ queryKey: ["station-request", requestId] });
      queryClient.invalidateQueries({ queryKey: ["station-requests"] });
    },
  });
}
