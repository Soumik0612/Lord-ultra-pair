export type LicenseType = 'MIT' | 'Apache-2.0' | 'ISC';
export type DeployTarget = 'render' | 'railway' | 'vps' | 'local';
export type BotPrefix = '.' | '!' | '/' | '#';

export interface BotModule {
  id: string;
  label: string;
  command: string;
  description: string;
  enabled: boolean;
}

export interface CustomCommand {
  id: string;
  trigger: string;
  response: string;
}

export interface BotConfig {
  botName: string;
  repoName: string;
  githubUsername: string;
  branch: string;
  authorName: string;
  prefix: BotPrefix;
  ownerNumber: string;
  sessionFolder: string;
  license: LicenseType;
  deployTarget: DeployTarget;
  autoReadMessages: boolean;
  rejectCalls: boolean;
  welcomeMessage: string;
  modules: BotModule[];
  customCommands: CustomCommand[];
}

export interface PairingSession {
  id: string;
  method?: 'code' | 'qr';
  phoneNumber: string;
  countryCode: string;
  nationalNumber: string;
  botName: string;
  code: string;
  qrDataUrl?: string;
  createdAt: number;
  expiresAt: number;
  mode: 'live' | 'preview';
}

export interface GeneratedRepoFile {
  path: string;
  content: string;
  language: 'json' | 'javascript' | 'html' | 'markdown' | 'yaml' | 'text' | 'env';
  sizeBytes: number;
}

export interface CountryCodeOption {
  code: string;
  iso: string;
  label: string;
  example: string;
}
