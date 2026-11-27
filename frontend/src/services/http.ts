
import axios, { AxiosRequestConfig } from 'axios';

// Get the backend URL from the environment variable.
// Remove extra slashes from the end of the URL.
const baseURL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '');

// Show an error if the backend URL is missing in the browser.
if (!baseURL && typeof window !== 'undefined') {
  console.error('NEXT_PUBLIC_API_URL is not set. Frontend cannot reach the API.');
}

// Create a common Axios instance for all API requests.
export const apiClient = axios.create({
  // Use the backend URL from the environment variable.
  // Use localhost:3001 if no URL is provided.
  baseURL: baseURL || 'http://localhost:3001',

  // Allow cookies to be sent with API requests.
  withCredentials: true,

  // Send and receive JSON data by default.
  headers: { 'Content-Type': 'application/json' },

  // Return all HTTP status codes instead of throwing errors for non-2xx responses.
  validateStatus: () => true,
});

// Common header used when sending JSON data.
export const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
};

// Defines the common structure of an API response.
export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T;
}

// This function sends HTTP requests using Axios.
export async function apiRequest<T = unknown>(
  url: string,
  init?: RequestInit
): Promise<ApiResult<T>> {

  // Use GET as the default method if no method is provided.
  const method = (init?.method || 'GET').toUpperCase();

  // Prepare the configuration for the Axios request.
  const config: AxiosRequestConfig = {
    url,
    method: method as AxiosRequestConfig['method'],

    // Pass the signal so the request can be cancelled if needed.
    signal: init?.signal ?? undefined,
  };

  // If a request body is provided, convert its JSON string into an object.
  if (init?.body) {
    config.data = typeof init.body === 'string' ? JSON.parse(init.body as string) : init.body;
  }

  // Send the actual HTTP request using Axios.
  const response = await apiClient.request<T>(config);

  // Return the response in a common format.
  return {
    // True for successful HTTP status codes (200–299).
    ok: response.status >= 200 && response.status < 300,

    // Store the HTTP status code.
    status: response.status,

    // Store the response data received from the backend.
    data: response.data
  };
}
