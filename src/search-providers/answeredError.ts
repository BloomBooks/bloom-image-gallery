import { AxiosError, AxiosHeaders } from "axios";

// For tests: an axios error carrying the HTTP status and JSON body a server answered with.
export function answeredError(status: number, data: unknown): AxiosError {
  const error = new AxiosError(`Request failed with status code ${status}`);
  error.response = {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
  return error;
}
