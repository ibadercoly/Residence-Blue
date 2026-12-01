import { SetMetadata } from '@nestjs/common';

export const ALWAYS_AVAILABLE_KEY = 'always_available';

/**
 * Route toujours accessible, même à un compte de service qui n'est pas prévu
 * aujourd'hui (connexion, changement de mot de passe, lecture de son état).
 */
export const AlwaysAvailable = () => SetMetadata(ALWAYS_AVAILABLE_KEY, true);
