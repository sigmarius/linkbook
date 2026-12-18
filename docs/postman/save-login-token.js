// Только успешный логин: при ошибке access_token в ответе нет, старое значение не затираем.
const json = pm.response.json();

if (pm.response.code === 200 && json.access_token) {
    pm.collectionVariables.set("bearerToken", json.access_token);
}
