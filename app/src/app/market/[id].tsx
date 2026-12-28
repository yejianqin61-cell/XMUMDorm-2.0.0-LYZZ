import * as React from 'react';
import {useLocalSearchParams} from 'expo-router';
import {SharedBoundary} from '@/components/ui/SharedBoundary';
import {MarketDetailScreen} from '@/features/marketplace/MarketScreens';
export default function MarketRoute():React.ReactElement {const {id,published}=useLocalSearchParams<{id:string|string[];published?:string}>();return <SharedBoundary><MarketDetailScreen published={published==='1'} itemId={typeof id==='string'?id:''}/></SharedBoundary>;}
