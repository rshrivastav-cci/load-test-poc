// The user journey exercised by every test type.
// Replace the requests below with the flows of the system under test.
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { BASE_URL, defaultHeaders } from './config.js';

export function userJourney() {
  group('home page', () => {
    const res = http.get(`${BASE_URL}/`, { tags: { name: 'GET /' } });
    check(res, {
      'home: status is 200': (r) => r.status === 200,
    });
  });

  group('api request', () => {
    const payload = JSON.stringify({
      maxCaloriesPerSlice: 1000,
      mustBeVegetarian: false,
      excludedIngredients: [],
      excludedTools: [],
      maxNumberOfToppings: 5,
      minNumberOfToppings: 2,
    });
    const res = http.post(`${BASE_URL}/api/pizza`, payload, {
      headers: defaultHeaders({ Authorization: 'token abcdef0123456789' }),
      tags: { name: 'POST /api/pizza' },
    });
    check(res, {
      'api: status is 200': (r) => r.status === 200,
      'api: has pizza in body': (r) => r.json('pizza') !== undefined,
    });
  });

  // Think time between iterations to simulate real users.
  sleep(Math.random() * 2 + 1);
}
