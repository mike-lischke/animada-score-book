/*
 * Copyright (c) Mike Lischke. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 */

import type { MessageValue } from "../types.js";
import type { MessageKey } from "./en.js";

/**
 * The Brazilian Portuguese catalog. A key it does not hold is shown in English, so a translation may lag behind the
 * interface without breaking it.
 */
export const brazilianPortugueseMessages: Partial<Record<MessageKey, MessageValue>> = {
    "action.cancel": "Cancelar",
    "action.save": "Salvar",
    "action.reset": "Redefinir",

    "error.generic": "Não foi possível concluir a solicitação. Tente novamente.",
    "error.invalidCredentials": "O e-mail ou a senha estão incorretos.",

    "login.title": "Entrar",
    "login.demo": "Demonstração",
    "login.submit": "Entrar",
    "login.userTab": "Usuário",
    "login.groupTab": "Grupo",
    "login.email": "E-mail",
    "login.password": "Senha",
    "login.group": "Grupo",
    "login.emailPlaceholder": "Digite seu e-mail",
    "login.passwordPlaceholder": "Digite sua senha",
    "login.groupPasswordPlaceholder": "Digite a senha do grupo",
    "login.groupLoading": "Carregando…",
    "login.groupNone": "Nenhum grupo disponível",
    "login.groupSelect": "Selecione um grupo",
    "login.missingCredentials": "E-mail e senha são obrigatórios.",
    "login.missingGroupCredentials": "Grupo e senha são obrigatórios.",
    "login.invalidGroupCredentials": "Grupo ou senha incorretos.",
    "login.backendUnreachable": "O servidor não está acessível. Tente novamente mais tarde.",

    "settings.title": "Configurações",
    "settings.theme": "Tema de cores",
    "settings.language": "Idioma",
    "settings.languageAutomatic": "Automático ({language})",
    "settings.musicFont": "Fonte musical",
    "settings.fontVersion": "Versão",
    "settings.fontCopyright": "Direitos autorais",
    "settings.fontLicence": "Licença",
    "settings.fontSource": "Origem",
    "settings.zoom": "Zoom da partitura",
    "settings.autoExtend": "Adicionar um compasso quando as notas ultrapassam o último",
    "settings.permissionIndicator": "Mostrar indicador de permissões",
};
