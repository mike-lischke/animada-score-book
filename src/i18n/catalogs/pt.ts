/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { MessageValue } from "../types.js";
import type { MessageKey } from "./en.js";

/**
 * The European Portuguese catalog. A key it does not hold is shown in English, so a translation may lag behind the
 * interface without breaking it.
 */
export const portugueseMessages: Partial<Record<MessageKey, MessageValue>> = {
    "action.cancel": "Cancelar",
    "action.save": "Guardar",
    "action.reset": "Reiniciar",

    "error.generic": "Não foi possível concluir o pedido. Tente novamente.",
    "error.invalidCredentials": "O e-mail ou a palavra-passe estão incorretos.",

    "login.title": "Iniciar sessão",
    "login.demo": "Demonstração",
    "login.submit": "Entrar",
    "login.userTab": "Utilizador",
    "login.groupTab": "Grupo",
    "login.email": "E-mail",
    "login.password": "Palavra-passe",
    "login.group": "Grupo",
    "login.emailPlaceholder": "Introduza o seu e-mail",
    "login.passwordPlaceholder": "Introduza a palavra-passe",
    "login.groupPasswordPlaceholder": "Introduza a palavra-passe do grupo",
    "login.groupLoading": "A carregar…",
    "login.groupNone": "Sem grupos disponíveis",
    "login.groupSelect": "Escolher um grupo",
    "login.missingCredentials": "O e-mail e a palavra-passe são obrigatórios.",
    "login.missingGroupCredentials": "O grupo e a palavra-passe são obrigatórios.",
    "login.invalidGroupCredentials": "Grupo ou palavra-passe incorretos.",
    "login.backendUnreachable": "O servidor não está acessível. Tente novamente mais tarde.",

    "settings.title": "Definições",
    "settings.theme": "Tema de cores",
    "settings.language": "Idioma",
    "settings.languageAutomatic": "Automático ({language})",
    "settings.musicFont": "Tipo de letra musical",
    "settings.fontVersion": "Versão",
    "settings.fontCopyright": "Direitos de autor",
    "settings.fontLicence": "Licença",
    "settings.fontSource": "Origem",
    "settings.zoom": "Zoom da partitura",
    "settings.autoExtend": "Acrescentar um compasso quando as notas ultrapassam o último",
    "settings.permissionIndicator": "Mostrar indicador de permissões",
};
