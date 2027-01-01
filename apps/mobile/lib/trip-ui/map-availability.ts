import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { canMountMap } from '../trips/map-availability';

export const mapAvailable = canMountMap(Platform.OS, Constants.expoConfig?.extra?.androidMapsConfigured);
